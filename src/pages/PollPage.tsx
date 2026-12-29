import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Spotline } from '../components/Spotline'
import { LoadError, Loading, Page, useAction } from '../components/ui'
import { useI18n } from '../i18n'
import { castVote, closePoll, createEventFromPoll, deletePoll, loadPoll, type PollOption } from '../lib/api'
import { formatDate, formatTime, wazeLink } from '../lib/format'
import { useLive } from '../lib/useLive'
import { useNow } from '../lib/useNow'
import { NoAccess } from './ClubPage'

export function PollPage() {
  const { id = '' } = useParams()
  const { t, language } = useI18n()
  const navigate = useNavigate()
  const now = useNow()
  const { busy, run } = useAction()
  const [choosing, setChoosing] = useState<string | null>(null)
  const { data, error, loading, reload, retry } = useLive(`vote:${id}`, 'polls,poll_votes,members,events', () => loadPoll(id))

  // The database decides when voting is over. Ask it again once the time passes.
  const due = data ? !data.result.closed && Date.parse(data.poll.closes_at) <= now : false
  useEffect(() => {
    if (due) void reload()
  }, [due, now, reload])

  if (loading) return <Page title="" back="/"><Loading /></Page>
  if (error) return <Page title="" back="/"><LoadError error={error} retry={retry} /></Page>
  if (!data) return <NoAccess />

  const { poll, options, votes, members, me, event } = data
  const { closed, totals } = data.result
  const mine = choosing ?? votes.find((v) => v.member_id === me.id)?.option_id
  const top = totals ? Math.max(...Object.values(totals)) : 0
  const leaders = closed ? options.filter((o) => totals?.[o.id] === top) : []
  const when = `${formatDate(poll.closes_at, language)}, ${formatTime(poll.closes_at, language)}`
  const isOrganizer = me.role === 'organizer'
  const canPlan = poll.kind === 'place' || poll.kind === 'time'
  const nameOf = (o: PollOption) => o.label ?? o.place ?? (o.starts_at ? `${formatDate(o.starts_at, language)}, ${formatTime(o.starts_at, language)}` : '')
  const names = (option: string) => votes.filter((v) => v.option_id === option)
    .flatMap((v) => members.find((m) => m.id === v.member_id)?.nickname ?? [])

  const choose = (option: string) => run(async () => {
    setChoosing(option)
    try {
      await castVote(id, option)
    } finally {
      await reload()
      setChoosing(null)
    }
  })

  return (
    <Page title={poll.title} back={`/club/${poll.club_id}`}>
      <div>
        <p>{closed ? t('voteClosed') : t('closesAt', { when })}</p>
        <p className="muted">{t('votedCount', { n: poll.voted })}{poll.hide_votes && `. ${t(closed ? 'hiddenClosed' : 'hiddenOpen')}`}</p>
      </div>
      {event && <Link className="button primary" to={`/event/${event.id}`}>{t('openEvent')}</Link>}
      {closed && !event && isOrganizer && canPlan && leaders.length > 1 && <p className="notice">{t(top === 0 ? 'noVotesChoose' : 'tieChoose')}</p>}

      <ul className="stack">
        {options.map((option) => {
          const people = poll.hide_votes ? [] : names(option.id)
          const leads = leaders.includes(option)
          return (
            <li key={option.id} className={`card option ${mine === option.id ? 'mine' : ''} ${leads && top > 0 ? 'leader' : ''}`}>
              <div className="option-head">
                <h2 dir="auto">{nameOf(option)}</h2>
                {totals && <span className="votes">{t('votesCount', { n: totals[option.id] ?? 0 })}</span>}
              </div>
              <Spotline spot={poll.kind === 'time' ? { starts_at: null, price: null } : option} />
              {people.length > 0 && <p className="muted">{people.map((name, i) => <span key={name}>{i > 0 && ', '}<bdi>{name}</bdi></span>)}</p>}
              {!closed && (
                <button className="button vote" aria-pressed={mine === option.id} disabled={busy} onClick={() => choose(option.id)}
                  aria-label={`${t(mine === option.id ? 'yourChoice' : 'voteForThis')}: ${nameOf(option)}`}>
                  {t(mine === option.id ? 'yourChoice' : 'voteForThis')}
                </button>
              )}
              {closed && isOrganizer && leads && poll.kind === 'time' && (
                <Link className="button primary" to={`/club/${poll.club_id}/new-event`} state={{ startsAt: option.starts_at }}>{t('planAtTime')}</Link>
              )}
              {closed && !event && isOrganizer && leads && poll.kind === 'place' && (
                <button className="button primary" disabled={busy} onClick={() => run(async () => {
                  navigate(`/event/${await createEventFromPoll(id, option.id)}`)
                })}>{t('makeEvent')}</button>
              )}
              {option.place && <a className="link" href={wazeLink({ ...option, place: option.place })} target="_blank" rel="noreferrer">{t('openWaze')}</a>}
            </li>
          )
        })}
      </ul>

      {!closed && (
        <a className="button" target="_blank" rel="noreferrer"
          href={`https://wa.me/?text=${encodeURIComponent(t('voteMessage', { title: poll.title, when, link: `${location.origin}/vote/${id}` }))}`}>
          {t('shareVote')}
        </a>
      )}
      {isOrganizer && (
        <div className="row">
          {!closed && <button className="button" disabled={busy} onClick={() => confirm(t('closeVoteConfirm')) && run(async () => {
            await closePoll(id)
            await reload()
          })}>{t('closeVote')}</button>}
          <button className="button danger" disabled={busy} onClick={() => confirm(t('deleteVoteConfirm')) && run(async () => {
            await deletePoll(id)
            navigate(`/club/${poll.club_id}`, { replace: true })
          })}>{t('deleteVote')}</button>
        </div>
      )}
    </Page>
  )
}
