import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, expect, it } from 'vitest'
import { asUser, createDatabase, createUser } from './database.ts'

let db: PGlite
let organizer: string, noa: string, club: string

const rows = (user: string, sql: string, params: unknown[] = []) =>
  asUser(db, user, async (tx) => (await tx.query<any>(sql, params)).rows)
const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
const newPoll = async (kind: string, options: object[], user = organizer) =>
  (await rows(user, "select create_poll($1, 'Vote', $2, false, $3, $4) as id", [club, inHours(24), options, kind]))[0].id as string
const optionsOf = (poll: string) =>
  rows(noa, 'select id, label, place, starts_at, lat, price::float from poll_options where poll_id = $1 order by position', [poll])

beforeAll(async () => {
  db = await createDatabase()
}, 60_000)

beforeEach(async () => {
  ;[organizer, noa] = [await createUser(db), await createUser(db)]
  club = (await rows(organizer, "select create_club('C', 'Org') as id"))[0].id
  const [{ code }] = await rows(organizer, 'select code from club_invites')
  await rows(noa, "select join_club($1, 'Noa')", [code])
})

it('a food vote needs only names, with an optional price', async () => {
  const poll = await newPoll('food', [{ label: ' Pizza ', price: 40, place: 'ignored', lat: 1, lng: 1 }, { label: 'Sushi' }])
  const options = await optionsOf(poll)
  expect(options).toMatchObject([
    { label: 'Pizza', price: 40, place: null, starts_at: null, lat: null }, { label: 'Sushi', price: null }])
  await rows(noa, 'select cast_vote($1, $2)', [poll, options[1].id])
  const [{ r }] = await rows(organizer, 'select poll_result($1) as r', [poll])
  expect(r.totals[options[1].id]).toBe(1)
})

it('a time vote needs only dates, all after closing', async () => {
  const options = await optionsOf(await newPoll('time', [{ starts_at: inHours(48) }, { starts_at: inHours(72) }]))
  expect(options.every((o) => o.starts_at && !o.label && !o.place)).toBe(true)
  await expect(newPoll('time', [{ starts_at: inHours(1) }, { starts_at: inHours(72) }])).rejects.toThrow('closes_too_late')
})

it('refuses options that miss what their type needs', async () => {
  const full = { label: 'A', place: 'A', starts_at: inHours(48) }
  await expect(newPoll('food', [full, { label: null, place: 'B' }])).rejects.toThrow()
  await expect(newPoll('other', [full, { label: '  ' }])).rejects.toThrow()
  await expect(newPoll('time', [full, { label: 'B' }])).rejects.toThrow()
  await expect(newPoll('place', [full, { place: 'B' }])).rejects.toThrow('option_incomplete')
  await expect(newPoll('place', [full, { starts_at: inHours(48) }])).rejects.toThrow('option_incomplete')
  await expect(newPoll('music', [full, full])).rejects.toThrow()
})

it('only organizers create any type, and only a place vote becomes an event', async () => {
  for (const kind of ['place', 'time', 'food', 'other']) {
    const options = [1, 2].map((n) => ({ label: `L${n}`, place: `P${n}`, starts_at: inHours(48) }))
    await expect(newPoll(kind, options, noa)).rejects.toThrow('not_allowed')
    const poll = await newPoll(kind, options)
    await rows(organizer, 'select close_poll($1)', [poll])
    const make = rows(organizer, 'select create_event_from_poll($1, $2) as id', [poll, (await optionsOf(poll))[0].id])
    if (kind === 'place') expect((await make)[0].id).toBeTruthy()
    else await expect(make).rejects.toThrow('not_allowed')
  }
})
