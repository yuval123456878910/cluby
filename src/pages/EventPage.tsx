import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Items } from '../components/Items'
import { Spotline } from '../components/Spotline'
import { LoadError, Loading, Page, useAction, useCopy } from '../components/ui'
import { useI18n } from '../i18n'
import { answerEvent, deleteEvent, loadEvent, type AnswerValue, type Member } from '../lib/api'
import { formatDate, formatPrice, formatTime, wazeLink } from '../lib/format'
import { useLive } from '../lib/useLive'
import { useNow } from '../lib/useNow'
import { NoAccess } from './ClubPage'

const CHOICES: AnswerValue[] = ['yes', 'maybe', 'no']

export function EventPage() {
  const { id = '' } = useParams()
  const { t, language } = useI18n()
  const navigate = useNavigate()
  const copy = useCopy()
  const now = useNow()
  const { busy, run } = useAction()
  const [choosing, setChoosing] = useState<AnswerValue | null>(null)
  const { data, error, loading, reload, retry } = useLive(`event:${id}`, 'events,event_answers,members,items', () => loadEvent(id))

  if (loading) return <Page title="" back="/"><Loading /></Page>
  if (error) return <Page title="" back="/"><LoadError error={error} retry={retry} /></Page>
  if (!data) return <NoAccess />

  const { event, members, me } = data
  const answers = new Map(data.answers.filter((a) => a.event_id === id).map((a) => [a.member_id, a.answer]))
  const started = Date.parse(event.starts_at) <= now
  const mine = choosing ?? answers.get(me.id)
  const when = `${formatDate(event.starts_at, language)}, ${formatTime(event.starts_at, language)}`
  const who = (answer?: AnswerValue) => members.filter((m) => answers.get(m.id) === answer)

  const choose = (answer: AnswerValue) => run(async () => {
    setChoosing(answer)
    try {
      await answerEvent(id, answer)
    } finally {
      await reload()
      setChoosing(null)
    }
  })

  return (
    <Page title={event.title} back={`/club/${event.club_id}`}>
      <section className="card">
        <div className="when">
          <strong dir="auto">{event.place}</strong>
          <Spotline spot={event} />
        </div>
        <h2 id="coming">{t(started ? 'answersClosed' : 'areYouComing')}</h2>
        <div className="answers" role="group" aria-labelledby="coming">
          {CHOICES.map((answer) => (
            <button key={answer} className={`button answer answer-${answer}`} aria-pressed={mine === answer}
              disabled={started || busy} onClick={() => choose(answer)}>{t(`answer_${answer}`)}</button>
          ))}
        </div>
        <a className="button" href={wazeLink(event)} target="_blank" rel="noreferrer">{t('openWaze')}</a>
        {event.notes && <p className="notes" dir="auto">{event.notes}</p>}
      </section>

      <section className="card">
        <h2>{t('whosComing')}</h2>
        {CHOICES.map((answer) => <Names key={answer} title={t(`answer_${answer}`)} people={who(answer)} />)}
        <Names title={t('noAnswer')} people={who(undefined)} />
        {!started && (
          <button className="button" onClick={() => copy(t('reminder', {
            title: event.title, place: event.place, link: `${location.origin}/event/${id}`,
            when: event.price === null ? when : `${when}\n${Number(event.price) === 0 ? t('free') : t('perPerson', { price: formatPrice(event.price, language) })}`,
          }))}>{t('copyReminder')}</button>
        )}
      </section>

      <Items event={event} items={data.items} members={members} me={me} reload={reload} />

      {me.role === 'organizer' && (
        <div className="row">
          <Link className="button" to={`/event/${id}/edit`}>{t('editEvent')}</Link>
          <button className="button danger" disabled={busy} onClick={() => confirm(t('deleteEventConfirm')) && run(async () => {
            await deleteEvent(id)
            navigate(`/club/${event.club_id}`, { replace: true })
          })}>{t('deleteEvent')}</button>
        </div>
      )}
    </Page>
  )
}

function Names({ title, people }: { title: string; people: Member[] }) {
  return (
    <div className="names">
      <h3>{title} <span className="count">{people.length}</span></h3>
      {people.length > 0 && <p>{people.map((m, i) => <span key={m.id}>{i > 0 && ', '}<bdi>{m.nickname}</bdi></span>)}</p>}
    </div>
  )
}
