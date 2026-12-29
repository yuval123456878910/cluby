import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asUser, createDatabase, createUser } from './database.ts'

let db: PGlite
let organizer: string, member: string, stranger: string
let club: string, code: string

const call = async <T = any>(user: string | null, sql: string, params: unknown[] = [], ip = ''): Promise<T> =>
  asUser(db, user, async (tx) => (await tx.query<{ r: T }>(`select ${sql} as r`, params)).rows[0].r, ip)
const rows = (user: string | null, sql: string, params: unknown[] = []) =>
  asUser(db, user, async (tx) => (await tx.query<any>(sql, params)).rows)
const memberId = async (user: string) =>
  (await db.query<{ id: string }>('select id from members where user_id = $1 and club_id = $2', [user, club])).rows[0]?.id
const currentCode = async () =>
  (await db.query<{ code: string }>('select code from club_invites where club_id = $1', [club])).rows[0].code

beforeAll(async () => {
  db = await createDatabase()
}, 60_000)

beforeEach(async () => {
  ;[organizer, member, stranger] = [await createUser(db), await createUser(db), await createUser(db)]
  club = await call(organizer, "create_club('Hikers', 'Dana')")
  code = await currentCode()
  await call(member, 'join_club($1, $2)', [code, 'Noa'])
})

describe('privacy', () => {
  it('has Row Level Security on every table', async () => {
    const open = await db.query("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity")
    expect(open.rows).toEqual([])
  })

  it('a non-member cannot read a club, its members or its invite', async () => {
    for (const table of ['clubs', 'members', 'club_invites']) {
      expect(await rows(stranger, `select * from ${table}`)).toEqual([])
    }
  })

  it('someone who is not signed in cannot read or call anything', async () => {
    for (const table of ['clubs', 'members', 'club_invites', 'recovery_codes', 'code_attempts']) {
      await expect(rows(null, `select * from ${table}`)).rejects.toThrow(/permission denied/)
    }
    await expect(call(null, "create_club('X', 'Y')")).rejects.toThrow(/permission denied/)
  })

  it('no app function is open to signed-out visitors, and private ones are closed', async () => {
    const open = await db.query(`select p.oid::regprocedure::text as f from pg_proc p
      where (p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute'))
         or (p.pronamespace = 'private'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute')
             and p.proname not in ('is_member', 'is_organizer', 'can_see_vote'))`)
    expect(open.rows).toEqual([])
  })

  it('members see the club but not the invite; nobody reads hashes or attempts', async () => {
    expect(await rows(member, 'select * from clubs')).toHaveLength(1)
    expect(await rows(member, 'select * from members')).toHaveLength(2)
    expect(await rows(member, 'select * from club_invites')).toEqual([])
    await expect(rows(organizer, 'select * from recovery_codes')).rejects.toThrow(/permission denied/)
    await expect(rows(organizer, 'select * from code_attempts')).rejects.toThrow(/permission denied/)
  })
})

describe('changing things', () => {
  it('nobody can write to members directly, even an organizer', async () => {
    await expect(rows(stranger, "insert into members (club_id, user_id, nickname) values ($1, $2, 'X')", [club, stranger])).rejects.toThrow(/permission denied/)
    await expect(rows(member, "update members set role = 'organizer'")).rejects.toThrow(/permission denied/)
    await expect(rows(organizer, 'delete from members')).rejects.toThrow(/permission denied/)
  })

  it('only organizers rename the club', async () => {
    expect(await rows(member, "update clubs set name = 'Hacked' returning id")).toEqual([])
    expect(await rows(organizer, "update clubs set name = 'Walkers' returning name")).toEqual([{ name: 'Walkers' }])
  })

  it('members cannot use organizer functions', async () => {
    const target = await memberId(organizer)
    await expect(call(member, 'replace_invite($1)', [club])).rejects.toThrow('not_allowed')
    await expect(call(member, 'remove_member($1)', [target])).rejects.toThrow('not_allowed')
    await expect(call(member, "set_member_role($1, 'organizer')", [await memberId(member)])).rejects.toThrow('not_allowed')
  })

  it('the last organizer cannot leave or be demoted until there is another', async () => {
    const me = await memberId(organizer)
    await expect(call(organizer, "set_member_role($1, 'member')", [me])).rejects.toThrow('last_organizer')
    await expect(call(organizer, 'remove_member($1)', [me])).rejects.toThrow('last_organizer')
    await call(organizer, "set_member_role($1, 'organizer')", [await memberId(member)])
    await call(organizer, 'remove_member($1)', [me])
    expect(await rows(organizer, 'select * from clubs')).toEqual([])
  })
})

describe('joining', () => {
  it('codes are long and random', () => expect(code).toMatch(/^[0-9a-f]{32}$/))

  it('rejects a wrong code and a taken nickname', async () => {
    expect(await call(stranger, "join_club('wrong', 'Z')")).toEqual({ error: 'invalid_code' })
    expect(await call(stranger, 'join_club($1, $2)', [code, ' dana '])).toEqual({ error: 'nickname_taken' })
    expect(await memberId(stranger)).toBeUndefined()
  })

  it('joining twice keeps one membership', async () => {
    expect(await call(member, 'join_club($1, $2)', [code, 'Other'])).toEqual({ club_id: club })
    expect(await rows(member, 'select * from members')).toHaveLength(2)
  })

  it('a replaced link stops working', async () => {
    const fresh = await call<string>(organizer, 'replace_invite($1)', [club])
    expect(await call(stranger, 'join_club($1, $2)', [code, 'Z'])).toEqual({ error: 'invalid_code' })
    expect(await call(stranger, 'join_club($1, $2)', [fresh, 'Z'])).toEqual({ club_id: club })
  })

  it('a removed member loses access and cannot return with the old link', async () => {
    await call(organizer, 'remove_member($1)', [await memberId(member)])
    expect(await rows(member, 'select * from clubs')).toEqual([])
    expect(await call(member, 'join_club($1, $2)', [code, 'Noa'])).toEqual({ error: 'invalid_code' })
  })

  it('blocks a person after 5 wrong codes, even with the right one', async () => {
    for (let i = 0; i < 5; i++) await call(stranger, "preview_invite('wrong')")
    expect(await call(stranger, 'join_club($1, $2)', [code, 'Z'])).toEqual({ error: 'too_many_attempts' })
    expect(await call(stranger, "recover_access('wrong')")).toEqual({ error: 'too_many_attempts' })
  })

  it('blocks a network that keeps switching identities', async () => {
    for (let i = 0; i < 30; i++) await call(await createUser(db), "preview_invite('wrong')", [], '203.0.113.9')
    expect(await call(stranger, 'preview_invite($1)', [code], '203.0.113.9')).toEqual({ error: 'too_many_attempts' })
    expect(await call(stranger, 'preview_invite($1)', [code], '203.0.113.10')).toMatchObject({ name: 'Hikers' })
  })
})

describe('recovery', () => {
  it('stores only a hash and moves access to the new phone', async () => {
    const recovery = await call<string>(organizer, 'new_recovery_code()')
    expect(recovery).toMatch(/^([0-9A-F]{4}-){5}[0-9A-F]{4}$/)
    const stored = await db.query('select * from recovery_codes where user_id = $1', [organizer])
    expect(JSON.stringify(stored.rows).toLowerCase()).not.toContain(recovery.replaceAll('-', '').toLowerCase())

    expect(await call(stranger, 'recover_access($1)', [recovery.toLowerCase()])).toEqual({ clubs: 1 })
    expect(await rows(stranger, 'select * from club_invites')).toHaveLength(1)
    expect(await rows(organizer, 'select * from clubs')).toEqual([])
  })

  it('merges when the new phone already joined the same club', async () => {
    const recovery = await call<string>(member, 'new_recovery_code()')
    await call(stranger, 'join_club($1, $2)', [code, 'Noa 2'])
    const original = await memberId(member)
    expect(await call(stranger, 'recover_access($1)', [recovery])).toEqual({ clubs: 1 })
    expect(await memberId(stranger)).toBe(original)
    expect(await rows(stranger, 'select * from members')).toHaveLength(2)
  })

  it('a new code cancels the old one', async () => {
    const old = await call<string>(member, 'new_recovery_code()')
    await call(member, 'new_recovery_code()')
    expect(await call(stranger, 'recover_access($1)', [old])).toEqual({ error: 'invalid_code' })
  })
})
