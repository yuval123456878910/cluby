import { Link, useNavigate, useParams } from 'react-router'
import { EventCard } from '../components/EventCard'
import { Invite } from '../components/Invite'
import { PollCard } from '../components/PollCard'
import { LoadError, Loading, Message, Page, useAction } from '../components/ui'
import { useI18n } from '../i18n'
import { loadClub, removeMember, setRole, type Member, type Poll } from '../lib/api'
import { useLive } from '../lib/useLive'
import { useNow } from '../lib/useNow'

export function ClubPage() {
  const { id = '' } = useParams()
  const { t } = useI18n()
  const navigate = useNavigate()
  const { busy, run } = useAction()
  const now = useNow()
  const { data, error, loading, reload, retry } = useLive(`club:${id}`, 'clubs,members,events,event_answers,polls,poll_votes', () => loadClub(id))

  if (loading) return <Page title="" back="/"><Loading /></Page>
  if (error) return <Page title="" back="/"><LoadError error={error} retry={retry} /></Page>
  if (!data) return <NoAccess />

  const { club, members, me, inviteCode, events, answers, votes } = data
  // Once a vote has become an event, the event replaces it here.
  const polls = data.polls.filter((p) => !events.some((e) => e.poll_id === p.id))
    .sort((a, b) => Date.parse(a.closes_at) - Date.parse(b.closes_at))
  // Results stay in view for a week, then move to the older votes.
  const isOld = (p: Poll) => Date.parse(p.closes_at) < now - 7 * 86_400_000
  const card = (poll: Poll) => (
    <PollCard key={poll.id} poll={poll} closed={Date.parse(poll.closes_at) <= now}
      voted={votes.some((v) => v.poll_id === poll.id && v.member_id === me.id)} />
  )
  const oldPolls = polls.filter(isOld).reverse()
  const upcoming = events.filter((e) => Date.parse(e.starts_at) > now)
  const past = events.filter((e) => Date.parse(e.starts_at) <= now).reverse()
  const alone = members.length === 1
  const isOrganizer = me.role === 'organizer'
  const change = (action: () => Promise<void>) => run(async () => {
    await action()
    await reload()
  })

  return (
    <Page title={club.name} back="/">
      <section className="stack">
        <h2>{t('nextEvent')}</h2>
        {upcoming.length === 0 && <p className="muted">{t(isOrganizer ? 'noEventsOrganizer' : 'noEvents')}</p>}
        {upcoming.map((event) => <EventCard key={event.id} event={event} answers={answers} myId={me.id} />)}
        {isOrganizer && <Link className={`button ${alone ? '' : 'primary'}`} to={`/club/${id}/new-event`}>{t('newEvent')}</Link>}
        {past.length > 0 && (
          <details className="past">
            <summary>{t('pastEvents', { n: past.length })}</summary>
            <div className="stack">{past.map((event) => <EventCard key={event.id} event={event} answers={answers} myId={me.id} started />)}</div>
          </details>
        )}
      </section>
      {(polls.length > 0 || isOrganizer) && (
        <section className="stack">
          <h2>{t('votes')}</h2>
          {polls.filter((p) => !isOld(p)).map(card)}
          {isOrganizer && <Link className="button" to={`/club/${id}/new-vote`}>{t('newVote')}</Link>}
          {oldPolls.length > 0 && (
            <details className="past">
              <summary>{t('oldVotes', { n: oldPolls.length })}</summary>
              <div className="stack">{oldPolls.map(card)}</div>
            </details>
          )}
        </section>
      )}
      <Link className="button" to={`/club/${id}/rules`}>{t('rules')}</Link>
      {inviteCode && <Invite club={club} code={inviteCode} main={alone} onChange={reload} />}
      <section className="card">
        <h2>{t('members', { n: members.length })}</h2>
        <ul className="people">
          {members.map((member) => (
            <li key={member.id}>
              <Person member={member} isMe={member.id === me.id} />
              {isOrganizer && member.id !== me.id && (
                <details>
                  <summary aria-label={`${t('manage')}: ${member.nickname}`}>{t('manage')}</summary>
                  <div className="row">
                    <button className="button" disabled={busy}
                      onClick={() => change(() => setRole(member.id, member.role === 'organizer' ? 'member' : 'organizer'))}>
                      {t(member.role === 'organizer' ? 'removeOrganizer' : 'makeOrganizer')}
                    </button>
                    <button className="button danger" disabled={busy}
                      onClick={() => confirm(t('removeConfirm', { name: member.nickname })) && change(() => removeMember(member.id))}>
                      {t('removeMember')}
                    </button>
                  </div>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>
      <button className="link danger" disabled={busy} onClick={() => confirm(t('leaveConfirm')) && run(async () => {
        await removeMember(me.id)
        navigate('/', { replace: true })
      })}>{t('leaveClub')}</button>
    </Page>
  )
}

function Person({ member, isMe }: { member: Member; isMe: boolean }) {
  const { t } = useI18n()
  return (
    <span className="person">
      <bdi>{member.nickname}</bdi>
      {isMe && <small className="tag">{t('you')}</small>}
      {member.role === 'organizer' && <small className="tag strong">{t('organizer')}</small>}
    </span>
  )
}

export function NoAccess() {
  const { t } = useI18n()
  return (
    <Page title="" back="/">
      <Message title={t('notMemberTitle')} text={t('notMemberText')}>
        <Link className="button primary" to="/settings">{t('useRecovery')}</Link>
      </Message>
    </Page>
  )
}
