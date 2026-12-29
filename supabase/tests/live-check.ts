// Checks the real Supabase project using only the publishable key: npm run test:live
// It leaves one club named "Club live check" and a few anonymous users behind.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.VITE_SUPABASE_URL!
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY!
let failures = 0
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failures++
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(detail))
}
const until = async (test: () => boolean, ms = 10_000) => {
  const end = Date.now() + ms
  while (!test() && Date.now() < end) await new Promise((r) => setTimeout(r, 100))
  return test()
}
const person = async () => {
  const client = createClient(url, key, { auth: { persistSession: false } })
  const { error } = await client.auth.signInAnonymously()
  if (error) throw error
  return client
}
const watch = async (client: SupabaseClient) => {
  const seen: any[] = []
  let status = ''
  let flowing = false
  client.channel('check').on('system', {}, (m: any) => { flowing ||= m.status === 'ok' }).on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, (p) => seen.push(p))
    .subscribe((s) => { status = s })
  await until(() => status === 'SUBSCRIBED' && flowing, 20_000)
  return { seen, status: () => (flowing ? status : 'not flowing') }
}

const signedOut = createClient(url, key, { auth: { persistSession: false } })
const [organizer, a, b, c, outsider] = await Promise.all([person(), person(), person(), person(), person()])

const created = await organizer.rpc('create_club', { p_name: 'Club live check', p_nickname: 'Organizer' })
check('create a club', !created.error, created.error)
const club = created.data as string
const invite = await organizer.from('club_invites').select('code').eq('club_id', club)
const code = invite.data?.[0]?.code as string
check('organizer can read the invite', /^[0-9a-f]{32}$/.test(code), invite)

const first = await a.rpc('join_club', { p_code: code, p_nickname: 'A' })
check('first member joins', first.data?.club_id === club, first)
const [orgView, memberView, outsideView] = await Promise.all([watch(organizer), watch(a), watch(outsider)])
check('live updates connect', [orgView, memberView, outsideView].every((v) => v.status() === 'SUBSCRIBED'), orgView.status())

const joins = await Promise.all([b.rpc('join_club', { p_code: code, p_nickname: 'B' }), c.rpc('join_club', { p_code: code, p_nickname: 'C' })])
check('two more members join', joins.every((j) => j.data?.club_id === club), joins)
const names = (seen: any[]) => seen.filter((p) => p.eventType === 'INSERT').map((p) => p.new.nickname).sort().join()
await until(() => names(orgView.seen) === 'B,C' && names(memberView.seen) === 'B,C')
check('organizer sees joins live', names(orgView.seen) === 'B,C', orgView.seen)
check('member sees joins live', names(memberView.seen) === 'B,C', memberView.seen)
check('outsider gets no live updates', names(outsideView.seen) === '', outsideView.seen)

const outside = await Promise.all(['clubs', 'members', 'club_invites'].map((t) => outsider.from(t).select('*')))
check('outsider reads nothing', outside.every((r) => !r.error && r.data?.length === 0), outside)
const anonymous = await Promise.all(['clubs', 'members', 'club_invites', 'recovery_codes', 'code_attempts'].map((t) => signedOut.from(t).select('*')))
check('signed-out visitor is refused', anonymous.every((r) => r.error), anonymous.map((r) => r.data))
const secrets = await Promise.all(['recovery_codes', 'code_attempts'].map((t) => organizer.from(t).select('*')))
check('hashes and attempts are unreadable', secrets.every((r) => r.error), secrets.map((r) => r.data))
check('member cannot read the invite', (await a.from('club_invites').select('*')).data?.length === 0)
check('member cannot edit members', Boolean((await a.from('members').update({ role: 'organizer' }).eq('club_id', club)).error))
check('member cannot replace the invite', Boolean((await a.rpc('replace_invite', { p_club: club })).error))

const recovery = await b.rpc('new_recovery_code')
const newPhone = await person()
const recovered = await newPhone.rpc('recover_access', { p_code: recovery.data })
check('recovery code works on a new phone', recovered.data?.clubs === 1, recovered)
check('old phone loses access', (await b.from('clubs').select('*')).data?.length === 0)

const target = (await organizer.from('members').select('id').eq('nickname', 'C').eq('club_id', club)).data?.[0]?.id
await organizer.rpc('remove_member', { p_member: target })
check('removed member loses access', (await c.from('clubs').select('*')).data?.length === 0)
check('removal arrives live', await until(() => memberView.seen.some((p) => p.eventType === 'DELETE')), memberView.seen)
const again = await c.rpc('join_club', { p_code: code, p_nickname: 'C' })
check('old link is refused', again.data?.error === 'invalid_code', again)
for (let i = 0; i < 4; i++) await c.rpc('preview_invite', { p_code: 'wrong' })
check('guessing is blocked', (await c.rpc('preview_invite', { p_code: 'wrong' })).data?.error === 'too_many_attempts')

console.log(failures ? `${failures} FAILED` : 'ALL PASSED')
process.exit(failures ? 1 : 0)
