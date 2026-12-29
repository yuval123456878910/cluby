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
const watch = async (client: SupabaseClient, ...tables: string[]) => {
  const seen: any[] = []
  let status = ''
  let flowing = false
  const channel = client.channel('check').on('system', {}, (m: any) => { flowing ||= m.status === 'ok' })
  for (const table of tables) channel.on('postgres_changes', { event: '*', schema: 'public', table }, (p) => seen.push(p))
  channel.subscribe((s) => { status = s })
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
const [orgView, memberView, outsideView] = await Promise.all([...[organizer, a, outsider].map((p) => watch(p, 'members', 'event_answers', 'polls', 'poll_votes', 'items'))])
check('live updates connect', [orgView, memberView, outsideView].every((v) => v.status() === 'SUBSCRIBED'), orgView.status())

const joins = await Promise.all([b.rpc('join_club', { p_code: code, p_nickname: 'B' }), c.rpc('join_club', { p_code: code, p_nickname: 'C' })])
check('two more members join', joins.every((j) => j.data?.club_id === club), joins)
const names = (seen: any[]) => seen.filter((p) => p.eventType === 'INSERT' && p.table === 'members').map((p) => p.new.nickname).sort().join()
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

const tomorrow = new Date(Date.now() + 86_400_000).toISOString()
const added = await organizer.from('events').insert({ club_id: club, title: 'Hike', starts_at: tomorrow, place: 'Haifa' }).select('id')
const event = added.data?.[0]?.id
check('organizer adds an event', Boolean(event), added.error)
check('member cannot add an event', Boolean((await a.from('events').insert({ club_id: club, title: 'X', starts_at: tomorrow, place: 'X' })).error))
const answered = await Promise.all([a.rpc('answer_event', { p_event: event, p_answer: 'yes' }), b.rpc('answer_event', { p_event: event, p_answer: 'no' })])
check('members answer', answered.every((r) => !r.error), answered)
const answersSeen = (seen: any[]) => seen.filter((p) => p.table === 'event_answers').length
check('answers arrive live', await until(() => answersSeen(orgView.seen) === 2 && answersSeen(memberView.seen) === 2), [orgView.seen, memberView.seen])
check('outsider gets no live answers', answersSeen(outsideView.seen) === 0)
check('outsider cannot read events', (await outsider.from('events').select('*')).data?.length === 0)
check('outsider cannot answer', Boolean((await outsider.rpc('answer_event', { p_event: event, p_answer: 'yes' })).error))
await a.from('event_answers').update({ answer: 'yes' }).eq('event_id', event)
const kept = await a.from('event_answers').select('answer').eq('event_id', event)
check("member cannot change someone else's answer", kept.data?.map((r) => r.answer).sort().join() === 'no,yes', kept)
await organizer.from('events').update({ starts_at: new Date(Date.now() - 60_000).toISOString() }).eq('id', event)
check('answers close when the event starts', (await a.rpc('answer_event', { p_event: event, p_answer: 'no' })).error?.message === 'event_started')

const later = new Date(Date.now() + 2 * 86_400_000).toISOString()
const places = [{ place: 'Haifa', starts_at: later, lat: 32.8, lng: 35, price: 50 }, { place: 'Eilat', starts_at: later }]
const newPoll = (client: SupabaseClient, hide: boolean) =>
  client.rpc('create_poll', { p_club: club, p_title: 'Trip', p_closes_at: tomorrow, p_hide_votes: hide, p_options: places })
check('member cannot create a vote', Boolean((await newPoll(a, false)).error))
for (const hide of [false, true]) {
  const kind = hide ? 'hidden vote' : 'open vote'
  const poll = (await newPoll(organizer, hide)).data as string
  const options = (await a.from('poll_options').select('id').eq('poll_id', poll).order('position')).data ?? []
  check(`${kind}: created with two places`, options.length === 2, options)
  const votes = await Promise.all([a, b].map((p) => p.rpc('cast_vote', { p_poll: poll, p_option: options[0]?.id })))
  check(`${kind}: members vote`, votes.every((v) => !v.error), votes)
  const counted = (seen: any[]) => seen.some((p) => p.table === 'polls' && p.new.id === poll && p.new.voted === 2)
  check(`${kind}: count arrives live`, await until(() => counted(orgView.seen) && counted(memberView.seen)))
  const leaked = orgView.seen.filter((p) => p.table === 'poll_votes' && p.new.poll_id === poll).length
  check(`${kind}: ${hide ? 'choices stay secret' : 'choices arrive live'}`, hide ? leaked === 0 : leaked === 2 || await until(() => orgView.seen.filter((p) => p.table === 'poll_votes' && p.new.poll_id === poll).length === 2), leaked)
  if (hide) check('hidden vote: organizer sees no totals or names', (await organizer.rpc('poll_result', { p_poll: poll })).data?.totals === null && (await organizer.from('poll_votes').select('*').eq('poll_id', poll)).data?.length === 0)
  check(`${kind}: outsider is blocked`, Boolean((await outsider.rpc('cast_vote', { p_poll: poll, p_option: options[0]?.id })).error) && (await outsider.from('polls').select('*')).data?.length === 0)
  await organizer.rpc('close_poll', { p_poll: poll })
  check(`${kind}: nobody votes after closing`, (await a.rpc('cast_vote', { p_poll: poll, p_option: options[1]?.id })).error?.message === 'poll_closed')
  const made = await organizer.rpc('create_event_from_poll', { p_poll: poll, p_option: options[0]?.id })
  check(`${kind}: winner becomes an event`, (await a.from('events').select('place, price').eq('id', made.data)).data?.[0]?.price === 50, made)
}

for (const [kind, options] of Object.entries({ food: [{ label: 'Pizza', price: 40 }, { label: 'Sushi' }], time: [{ starts_at: later }, { starts_at: new Date(Date.now() + 3 * 86_400_000).toISOString() }], other: [{ label: 'A' }, { label: 'B' }] })) {
  const poll = await organizer.rpc('create_poll', { p_club: club, p_title: kind, p_closes_at: tomorrow, p_hide_votes: false, p_options: options, p_kind: kind })
  const listed = (await a.from('poll_options').select('id').eq('poll_id', poll.data).order('position')).data ?? []
  await a.rpc('cast_vote', { p_poll: poll.data, p_option: listed[0]?.id })
  check(`${kind} vote works`, (await b.rpc('poll_result', { p_poll: poll.data })).data?.totals?.[listed[0]?.id] === 1, poll)
}

const item = (await organizer.from('items').insert({ event_id: event, club_id: club, name: 'Water' }).select('id')).data?.[0]?.id
check('organizer adds an item', Boolean(item))
const claims = await Promise.all([a, b].map((p) => p.rpc('claim_item', { p_item: item })))
check('two people claim at once, one gets it', claims.filter((r) => !r.error).length === 1 && claims.some((r) => r.error?.message === 'item_taken'), claims)
check('claim arrives live', await until(() => orgView.seen.some((p) => p.table === 'items' && p.new.claimed_by)))
check('outsider cannot see or claim items', (await outsider.from('items').select('*')).data?.length === 0 && Boolean((await outsider.rpc('claim_item', { p_item: item })).error))
await organizer.from('clubs').update({ rules: 'Be nice' }).eq('id', club)
await a.from('clubs').update({ rules: 'Hacked' }).eq('id', club)
check('members read the rules but cannot edit them', (await a.from('clubs').select('rules').eq('id', club)).data?.[0]?.rules === 'Be nice')

const recovery = await b.rpc('new_recovery_code')
const recovered = await outsider.rpc('recover_access', { p_code: recovery.data })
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
