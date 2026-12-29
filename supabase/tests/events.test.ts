import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, expect, it } from 'vitest'
import { asUser, createDatabase, createUser } from './database.ts'

let db: PGlite
let organizer: string, member: string, stranger: string, club: string, event: string

const rows = (user: string | null, sql: string, params: unknown[] = []) =>
  asUser(db, user, async (tx) => (await tx.query<any>(sql, params)).rows)
const answer = (user: string | null, value: string, id = event) =>
  rows(user, 'select answer_event($1, $2)', [id, value])
const addEvent = async (user: string, clubId = club, when = "now() + interval '1 day'") =>
  (await rows(user, `insert into events (club_id, title, starts_at, place) values ($1, 'Hike', ${when}, 'Haifa') returning id`, [clubId]))[0].id
const newClub = async (user: string) => (await rows(user, "select create_club('C', 'Org') as id"))[0].id

beforeAll(async () => {
  db = await createDatabase()
}, 60_000)

beforeEach(async () => {
  ;[organizer, member, stranger] = [await createUser(db), await createUser(db), await createUser(db)]
  club = await newClub(organizer)
  const [{ code }] = await rows(organizer, 'select code from club_invites')
  await rows(member, "select join_club($1, 'Noa')", [code])
  event = await addEvent(organizer)
  await answer(member, 'yes')
})

it('a non-member cannot read or answer an event', async () => {
  expect(await rows(stranger, 'select * from events')).toEqual([])
  expect(await rows(stranger, 'select * from event_answers')).toEqual([])
  await expect(answer(stranger, 'yes')).rejects.toThrow('not_allowed')
  await expect(answer(member, 'yes', crypto.randomUUID())).rejects.toThrow('not_allowed')
  await expect(answer(null, 'yes')).rejects.toThrow(/permission denied/)
})

it('a member changes only their own answer', async () => {
  await answer(organizer, 'no')
  await answer(member, 'maybe')
  const all = await rows(member, 'select m.nickname, a.answer from event_answers a join members m on m.id = a.member_id order by 1')
  expect(all).toEqual([{ nickname: 'Noa', answer: 'maybe' }, { nickname: 'Org', answer: 'no' }])
  for (const user of [member, organizer]) {
    await expect(rows(user, "update event_answers set answer = 'yes'")).rejects.toThrow(/permission denied/)
    await expect(rows(user, 'delete from event_answers')).rejects.toThrow(/permission denied/)
    await expect(rows(user, "insert into event_answers select event_id, member_id, club_id, 'no' from event_answers")).rejects.toThrow(/permission denied/)
  }
})

it('rejects anything except yes, maybe and no', async () => {
  await expect(answer(member, 'perhaps')).rejects.toThrow(/check constraint/)
})

it('nobody answers after the event starts, even an organizer', async () => {
  await rows(organizer, "update events set starts_at = now() - interval '1 second' where id = $1", [event])
  await expect(answer(member, 'no')).rejects.toThrow('event_started')
  await expect(answer(organizer, 'no')).rejects.toThrow('event_started')
  expect(await rows(member, 'select answer from event_answers')).toEqual([{ answer: 'yes' }])
})

it('only organizers add, edit or delete events', async () => {
  await expect(addEvent(member)).rejects.toThrow(/row-level security/)
  await expect(addEvent(stranger)).rejects.toThrow(/row-level security/)
  expect(await rows(member, "update events set title = 'X' returning id")).toEqual([])
  expect(await rows(member, 'delete from events returning id')).toEqual([])
  expect(await rows(organizer, "update events set title = 'New' returning title")).toEqual([{ title: 'New' }])
  expect(await rows(organizer, 'delete from events returning id')).toHaveLength(1)
  expect(await rows(organizer, 'select * from event_answers')).toEqual([])
})

it('an event cannot be moved to, or made in, another club', async () => {
  const other = await newClub(stranger)
  await expect(rows(organizer, 'update events set club_id = $1', [other])).rejects.toThrow(/permission denied/)
  await expect(addEvent(organizer, other)).rejects.toThrow(/row-level security/)
})

it('removing a member removes their answers', async () => {
  const [{ id }] = await rows(organizer, "select id from members where nickname = 'Noa'")
  await rows(organizer, 'select remove_member($1)', [id])
  expect(await rows(organizer, 'select * from event_answers')).toEqual([])
})
