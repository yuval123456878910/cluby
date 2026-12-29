import { Link } from 'react-router'
import { useI18n } from '../i18n'
import type { Poll } from '../lib/api'
import { formatDate, formatTime } from '../lib/format'

export function PollCard({ poll, voted, closed }: { poll: Poll; voted: boolean; closed: boolean }) {
  const { t, language } = useI18n()
  return (
    <Link className="event-card poll-card" to={`/vote/${poll.id}`}>
      <strong dir="auto">{poll.title}</strong>
      <span>{closed ? t('voteClosed') : t('closesAt', { when: `${formatDate(poll.closes_at, language)}, ${formatTime(poll.closes_at, language)}` })}</span>
      <span className="row-tight">
        <small className="tag">{t(`kind_${poll.kind}`)}</small>
        <small className="tag">{t('votedCount', { n: poll.voted })}</small>
        {!closed && <small className={`tag ${voted ? 'answer-yes' : 'strong'}`}>{t(voted ? 'youVoted' : 'needsVote')}</small>}
      </span>
    </Link>
  )
}
