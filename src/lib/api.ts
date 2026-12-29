import { currentUserId, ensureUser, supabase } from './supabase'

export type Club = { id: string; name: string; created_at: string }
export type Member = { id: string; club_id: string; user_id: string; nickname: string; role: 'organizer' | 'member'; joined_at: string }
export type EventDetails = { title: string; starts_at: string; place: string; notes: string }
export type ClubEvent = EventDetails & { id: string; club_id: string }
export type AnswerValue = 'yes' | 'maybe' | 'no'
export type Answer = { event_id: string; member_id: string; answer: AnswerValue }
export type Invitation = { club_id: string; name: string; already_member: boolean }

async function select<T>(table: string, filters: Record<string, string> = {}): Promise<T[]> {
  const { data, error } = await supabase.from(table).select('*').match(filters)
  if (error) throw error
  return data as T[]
}

async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args)
  if (error) throw error
  if (data && typeof data === 'object' && 'error' in data) throw new Error(String(data.error))
  return data as T
}

// A mistyped link is "not found", not a database error.
const isId = (value: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)

export async function myClubs(): Promise<Club[]> {
  if (!(await currentUserId())) return []
  return (await select<Club>('clubs')).sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export async function loadClub(id: string) {
  const userId = await currentUserId()
  if (!userId || !isId(id)) return null
  const [clubs, members, invites, events, answers] = await Promise.all([
    select<Club>('clubs', { id }),
    select<Member>('members', { club_id: id }),
    select<{ code: string }>('club_invites', { club_id: id }),
    select<ClubEvent>('events', { club_id: id }),
    select<Answer>('event_answers', { club_id: id }),
  ])
  const me = members.find((m) => m.user_id === userId)
  if (!clubs[0] || !me) return null
  members.sort((a, b) => Number(b.role === 'organizer') - Number(a.role === 'organizer') || a.joined_at.localeCompare(b.joined_at))
  events.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
  return { club: clubs[0], members, me, inviteCode: invites[0]?.code ?? null, events, answers }
}

export async function loadEvent(id: string) {
  if (!isId(id) || !(await currentUserId())) return null
  const [event] = await select<ClubEvent>('events', { id })
  const club = event && (await loadClub(event.club_id))
  return club ? { ...club, event } : null
}

export async function addEvent(club: string, details: EventDetails): Promise<string> {
  const { data, error } = await supabase.from('events').insert({ club_id: club, ...details }).select('id')
  if (error) throw error
  return data[0].id
}
export async function editEvent(id: string, details: EventDetails) {
  const { data, error } = await supabase.from('events').update(details).eq('id', id).select('id')
  if (error) throw error
  if (!data.length) throw new Error('not_allowed')
}
export async function deleteEvent(id: string) {
  const { data, error } = await supabase.from('events').delete().eq('id', id).select('id')
  if (error) throw error
  if (!data.length) throw new Error('not_allowed')
}
export const answerEvent = (event: string, answer: AnswerValue) => call<void>('answer_event', { p_event: event, p_answer: answer })

export async function createClub(name: string, nickname: string) {
  await ensureUser()
  return call<string>('create_club', { p_name: name, p_nickname: nickname })
}
export async function previewInvite(code: string) {
  await ensureUser()
  return call<Invitation>('preview_invite', { p_code: code })
}
export const joinClub = (code: string, nickname: string) =>
  call<{ club_id: string }>('join_club', { p_code: code, p_nickname: nickname })
export const replaceInvite = (club: string) => call<string>('replace_invite', { p_club: club })
export const setRole = (member: string, role: Member['role']) => call<void>('set_member_role', { p_member: member, p_role: role })
export const removeMember = (member: string) => call<void>('remove_member', { p_member: member })

export async function hasRecoveryCode() {
  return (await currentUserId()) ? call<boolean>('has_recovery_code') : false
}
export const newRecoveryCode = () => call<string>('new_recovery_code')
export async function recoverAccess(code: string) {
  await ensureUser()
  try {
    return await call<{ clubs: number }>('recover_access', { p_code: code })
  } catch (error) {
    if (error instanceof Error && error.message === 'invalid_code') throw new Error('invalid_recovery')
    throw error
  }
}
