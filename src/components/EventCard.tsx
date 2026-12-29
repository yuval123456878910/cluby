import { Link } from 'react-router'
import { useI18n } from '../i18n'
import type { Answer, ClubEvent } from '../lib/api'
import { Spotline } from './Spotline'

export function EventCard({ event, answers, myId, started }: { event: ClubEvent; answers: Answer[]; myId: string; started?: boolean }) {
  const { t } = useI18n()
  const mine = answers.find((a) => a.event_id === event.id && a.member_id === myId)
  const coming = answers.filter((a) => a.event_id === event.id && a.answer === 'yes').length
  return (
    <Link className="event-card" to={`/event/${event.id}`}>
      <strong dir="auto">{event.title}</strong>
      <span dir="auto">{event.place}</span>
      <Spotline spot={event} />
      <span className="row-tight">
        <small className="tag">{t('comingCount', { n: coming })}</small>
        {mine ? <small className={`tag answer-${mine.answer}`}>{t(`mine_${mine.answer}`)}</small>
          : !started && <small className="tag strong">{t('needsAnswer')}</small>}
      </span>
    </Link>
  )
}
