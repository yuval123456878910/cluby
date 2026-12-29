import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, expect, it } from 'vitest'
import { asUser, createDatabase, createUser } from './database.ts'

let db: PGlite
let organizer: string, noa: string, avi: string, stranger: string, club: string, event: string, item: string

const rows = (user: string | null, sql: string, params: unknown[] = []) =>
  asUser(db, user, async (tx) => (await tx.query<any>(sql, params)).rows)
const claim = (user: string | null, id = item) => rows(user, 'select claim_item($1)', [id])
const release = (user: string, id = item) => rows(user, 'select release_item($1)', [id])
const holder = async () =>
  (await rows(organizer, 'select m.nickname from items i left join members m on m.id = i.claimed_by where i.id = $1', [item]))[0].nickname
const addItem = async (user: string, eventId = event, clubId = club) =>
  (await rows(user, "insert into items (event_id, club_id, name) values ($1, $2, 'Water') returning id", [eventId, clubId]))[0].id

beforeAll(async () => {
  db = await createDatabase()
}, 60_000)

beforeEach(async () => {
  ;[organizer, noa, avi, stranger] = [await createUser(db), await createUser(db), await createUser(db), await createUser(db)]
  club = (await rows(organizer, "select create_club('C', 'Org') as id"))[0].id
  const [{ code }] = await rows(organizer, 'select code from club_invites')
  await rows(noa, "select join_club($1, 'Noa')", [code])
  await rows(avi, "select join_club($1, 'Avi')", [code])
  event = (await rows(organizer, "insert into events (club_id, title, starts_at, place) values ($1, 'Hike', now() + interval '1 day', 'Haifa') returning id", [club]))[0].id
  item = await addItem(organizer)
})

it('one person per item, and only they can release it', async () => {
  await claim(noa)
  await claim(noa)
  await expect(claim(avi)).rejects.toThrow('item_taken')
  await expect(release(avi)).rejects.toThrow('not_allowed')
  await expect(release(organizer)).rejects.toThrow('not_allowed')
  expect(await holder()).toBe('Noa')
  await release(noa)
  await claim(avi)
  expect(await holder()).toBe('Avi')
})

it('a non-member cannot read or claim items', async () => {
  expect(await rows(stranger, 'select * from items')).toEqual([])
  await expect(claim(stranger)).rejects.toThrow('not_allowed')
  await expect(claim(null)).rejects.toThrow(/permission denied/)
})

it('only organizers add and delete items, and nobody edits claims directly', async () => {
  await expect(addItem(noa)).rejects.toThrow(/row-level security/)
  expect(await rows(noa, 'delete from items returning id')).toEqual([])
  for (const user of [noa, organizer]) await expect(rows(user, 'update items set claimed_by = null')).rejects.toThrow(/permission denied/)
  expect(await rows(organizer, 'delete from items returning id')).toHaveLength(1)
})

it("an item cannot be added to another club's event", async () => {
  const other = (await rows(stranger, "select create_club('Other', 'S') as id"))[0].id
  await expect(addItem(stranger, event, other)).rejects.toThrow(/foreign key/)
  await expect(addItem(stranger, event, club)).rejects.toThrow(/row-level security/)
})

it('an item becomes free when its member is removed', async () => {
  await claim(noa)
  const [{ id }] = await rows(organizer, "select id from members where nickname = 'Noa'")
  await rows(organizer, 'select remove_member($1)', [id])
  expect(await holder()).toBeNull()
})

it('members read the rules and only organizers edit them', async () => {
  await rows(organizer, "update clubs set rules = 'Be nice' where id = $1", [club])
  expect(await rows(noa, 'select rules from clubs')).toEqual([{ rules: 'Be nice' }])
  expect(await rows(noa, "update clubs set rules = 'X' returning id")).toEqual([])
  expect(await rows(stranger, 'select rules from clubs')).toEqual([])
})
