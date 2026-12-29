import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, expect, it } from 'vitest'
import { asUser, createDatabase, createUser } from './database.ts'

let db: PGlite
let organizer: string, noa: string, avi: string, stranger: string, club: string

const rows = (user: string | null, sql: string, params: unknown[] = []) =>
  asUser(db, user, async (tx) => (await tx.query<any>(sql, params)).rows)
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
const places = (n = 3) => ['Haifa', 'Eilat', 'Jaffa', 'D', 'E', 'F', 'G'].slice(0, n).map((place, i) =>
  ({ place, starts_at: inHours(48 + i), ...(i === 0 ? { lat: 32.8, lng: 35, price: 50 } : {}) }))

async function newPoll(hide = false, user = organizer, options: unknown = places(), closes = inHours(24)) {
  const [{ id }] = await rows(user, "select create_poll($1, 'Trip', $2, $3, $4) as id", [club, closes, hide, options])
  const list = await rows(organizer, 'select id from poll_options where poll_id = $1 order by position', [id])
  return { id: id as string, options: list.map((o) => o.id as string) }
}
const vote = (user: string | null, poll: string, option: string) => rows(user, 'select cast_vote($1, $2)', [poll, option])
const result = async (user: string, poll: string) => (await rows(user, 'select poll_result($1) as r', [poll]))[0].r
const toEvent = async (user: string, poll: string, option: string) =>
  (await rows(user, 'select create_event_from_poll($1, $2) as id', [poll, option]))[0].id

beforeAll(async () => {
  db = await createDatabase()
}, 60_000)

beforeEach(async () => {
  ;[organizer, noa, avi, stranger] = [await createUser(db), await createUser(db), await createUser(db), await createUser(db)]
  club = (await rows(organizer, "select create_club('C', 'Org') as id"))[0].id
  const [{ code }] = await rows(organizer, 'select code from club_invites')
  await rows(noa, "select join_club($1, 'Noa')", [code])
  await rows(avi, "select join_club($1, 'Avi')", [code])
})

it('a non-member cannot read, vote or see results', async () => {
  const poll = await newPoll()
  await vote(noa, poll.id, poll.options[0])
  for (const table of ['polls', 'poll_options', 'poll_votes']) expect(await rows(stranger, `select * from ${table}`)).toEqual([])
  await expect(vote(stranger, poll.id, poll.options[0])).rejects.toThrow('not_allowed')
  await expect(result(stranger, poll.id)).rejects.toThrow('not_allowed')
  await expect(vote(null, poll.id, poll.options[0])).rejects.toThrow(/permission denied/)
})

it('each member has one vote and can change it until closing', async () => {
  const poll = await newPoll()
  await vote(noa, poll.id, poll.options[0])
  await vote(noa, poll.id, poll.options[1])
  expect((await result(avi, poll.id)).totals).toEqual({ [poll.options[0]]: 0, [poll.options[1]]: 1, [poll.options[2]]: 0 })
  expect(await rows(avi, 'select voted from polls where id = $1', [poll.id])).toEqual([{ voted: 1 }])
})

it('nobody can vote after closing time, even an organizer', async () => {
  const poll = await newPoll()
  await vote(noa, poll.id, poll.options[0])
  await rows(organizer, 'select close_poll($1)', [poll.id])
  for (const user of [noa, avi, organizer]) await expect(vote(user, poll.id, poll.options[1])).rejects.toThrow('poll_closed')
  expect((await result(avi, poll.id)).totals[poll.options[0]]).toBe(1)
})

it('votes cannot be written or changed directly', async () => {
  const poll = await newPoll()
  await vote(noa, poll.id, poll.options[0])
  for (const user of [avi, organizer]) {
    await expect(rows(user, 'update poll_votes set option_id = $1', [poll.options[1]])).rejects.toThrow(/permission denied/)
    await expect(rows(user, 'delete from poll_votes')).rejects.toThrow(/permission denied/)
    await expect(rows(user, "update polls set closes_at = now() + interval '9 days', hide_votes = false")).rejects.toThrow(/permission denied/)
  }
})

it('only organizers create, close, delete or turn a vote into an event', async () => {
  await expect(newPoll(false, noa)).rejects.toThrow('not_allowed')
  const poll = await newPoll()
  await expect(rows(noa, 'select close_poll($1)', [poll.id])).rejects.toThrow('not_allowed')
  await expect(toEvent(noa, poll.id, poll.options[0])).rejects.toThrow('not_allowed')
  expect(await rows(noa, 'delete from polls returning id')).toEqual([])
  expect(await rows(organizer, 'delete from polls where id = $1 returning id', [poll.id])).toHaveLength(1)
})

it('needs 2 to 6 places, a future closing time, and dates after closing', async () => {
  await expect(newPoll(false, organizer, places(1))).rejects.toThrow('option_count')
  await expect(newPoll(false, organizer, places(7))).rejects.toThrow('option_count')
  await expect(newPoll(false, organizer, places(), inHours(-1))).rejects.toThrow('past_time')
  await expect(newPoll(false, organizer, places(), inHours(60))).rejects.toThrow('closes_too_late')
})

it('a hidden vote shows only how many voted, then totals but never names', async () => {
  const poll = await newPoll(true)
  await vote(noa, poll.id, poll.options[0])
  await vote(avi, poll.id, poll.options[0])
  for (const user of [organizer, avi]) expect(await result(user, poll.id)).toEqual({ closed: false, totals: null })
  expect(await rows(organizer, 'select * from poll_votes')).toEqual([])
  expect(await rows(noa, 'select * from poll_votes')).toHaveLength(1)
  expect(await rows(organizer, 'select voted from polls where id = $1', [poll.id])).toEqual([{ voted: 2 }])
  await rows(organizer, 'select close_poll($1)', [poll.id])
  expect((await result(organizer, poll.id)).totals[poll.options[0]]).toBe(2)
  expect(await rows(organizer, 'select * from poll_votes')).toEqual([])
})

it('an open vote shows who voted', async () => {
  const poll = await newPoll()
  await vote(noa, poll.id, poll.options[0])
  expect(await rows(avi, 'select option_id from poll_votes')).toEqual([{ option_id: poll.options[0] }])
})

it('the winner becomes one event with its place, map location, date and price', async () => {
  const poll = await newPoll()
  await vote(noa, poll.id, poll.options[0])
  await expect(toEvent(organizer, poll.id, poll.options[0])).rejects.toThrow('poll_open')
  await rows(organizer, 'select close_poll($1)', [poll.id])
  await expect(toEvent(organizer, poll.id, poll.options[1])).rejects.toThrow('not_winner')
  const event = await toEvent(organizer, poll.id, poll.options[0])
  expect(await toEvent(organizer, poll.id, poll.options[0])).toBe(event)
  const [saved] = await rows(noa, 'select title, place, lat, lng, price::float from events')
  expect(saved).toEqual({ title: 'Trip', place: 'Haifa', lat: 32.8, lng: 35, price: 50 })
})

it('in a tie the organizer picks one of the leaders only', async () => {
  const poll = await newPoll()
  await vote(noa, poll.id, poll.options[0])
  await vote(avi, poll.id, poll.options[1])
  await rows(organizer, 'select close_poll($1)', [poll.id])
  await expect(toEvent(organizer, poll.id, poll.options[2])).rejects.toThrow('not_winner')
  expect(await toEvent(organizer, poll.id, poll.options[1])).toBeTruthy()
})

it('removing a member removes their vote and updates the count', async () => {
  const poll = await newPoll(true)
  await vote(noa, poll.id, poll.options[0])
  const [{ id }] = await rows(organizer, "select id from members where nickname = 'Noa'")
  await rows(organizer, 'select remove_member($1)', [id])
  expect(await rows(organizer, 'select voted from polls where id = $1', [poll.id])).toEqual([{ voted: 0 }])
})

it('rejects half a location, impossible coordinates and negative prices', async () => {
  const add = (extra: string, value: string) => rows(organizer,
    `insert into events (club_id, title, starts_at, place, ${extra}) values ($1, 'X', now(), 'X', ${value})`, [club])
  await expect(add('lat', '32')).rejects.toThrow(/check constraint/)
  await expect(add('lat, lng', '95, 35')).rejects.toThrow(/check constraint/)
  await expect(add('price', '-1')).rejects.toThrow(/check constraint/)
})
