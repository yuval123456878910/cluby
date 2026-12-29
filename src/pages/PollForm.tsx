import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { emptySpot, fromDraft, isReady, SpotFields, type SpotDraft } from '../components/SpotFields'
import { Field, LoadError, Loading, Page, useAction } from '../components/ui'
import { useI18n } from '../i18n'
import { createPoll, loadClub } from '../lib/api'
import { toInputs } from '../lib/format'
import { useLive } from '../lib/useLive'
import { NoAccess } from './ClubPage'

export function NewPoll() {
  const { id = '' } = useParams()
  const { data, error, loading, retry } = useLive(`new-vote:${id}`, '', () => loadClub(id))
  if (loading) return <Page title="" back={`/club/${id}`}><Loading /></Page>
  if (error) return <Page title="" back={`/club/${id}`}><LoadError error={error} retry={retry} /></Page>
  if (data?.me.role !== 'organizer') return <NoAccess />
  return <PollForm clubId={id} />
}

function PollForm({ clubId }: { clubId: string }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { busy, run } = useAction()
  const nextKey = useRef(2)
  const [title, setTitle] = useState('')
  const [options, setOptions] = useState(() => [0, 1].map((key) => ({ key, spot: emptySpot() })))
  const [closes, setCloses] = useState({ date: '', time: '' })
  const [hide, setHide] = useState(false)
  const ready = title.trim() && closes.date && closes.time && options.every((o) => isReady(o.spot))

  // The first place's date and time fill the others until they get their own.
  const change = (index: number, spot: SpotDraft) => setOptions((old) => {
    const before = old[index].spot
    return old.map((o, i) => {
      if (i === index) return { ...o, spot }
      if (index !== 0) return o
      return { ...o, spot: {
        ...o.spot,
        date: o.spot.date === before.date ? spot.date : o.spot.date,
        time: o.spot.time === before.time ? spot.time : o.spot.time,
      } }
    })
  })

  return (
    <Page title={t('newVote')} back={`/club/${clubId}`}>
      <form className="stack" onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const poll = await createPoll(clubId, {
            title: title.trim(), hideVotes: hide, options: options.map((o) => fromDraft(o.spot)),
            closesAt: new Date(`${closes.date}T${closes.time}`).toISOString(),
          })
          navigate(`/vote/${poll}`, { replace: true })
        })
      }}>
        <section className="card">
          <Field label={t('voteTitle')} placeholder={t('voteTitleExample')} maxLength={80} value={title} onChange={setTitle} />
        </section>
        {options.map((option, i) => (
          <fieldset className="card" key={option.key}>
            <legend>{t('optionNumber', { n: i + 1 })}</legend>
            <SpotFields future value={option.spot} onChange={(spot) => change(i, spot)} />
            {options.length > 2 && <button type="button" className="link danger" onClick={() => setOptions(options.filter((o) => o !== option))}>{t('removeOption')}</button>}
          </fieldset>
        ))}
        {options.length < 6 && (
          <button type="button" className="button" onClick={() => setOptions([...options, { key: nextKey.current++, spot: emptySpot(options[0].spot) }])}>{t('addOption')}</button>
        )}
        <section className="card">
          <h2>{t('votingCloses')}</h2>
          <div className="date-time">
            <Field label={t('date')} type="date" min={toInputs(new Date()).date} value={closes.date} onChange={(date) => setCloses({ ...closes, date })} />
            <Field label={t('time')} type="time" value={closes.time} onChange={(time) => setCloses({ ...closes, time })} />
          </div>
          <label className="switch">
            <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
            <span><strong>{t('hideVotes')}</strong><small>{t('hideVotesHint')}</small></span>
          </label>
          <button className="button primary" disabled={busy || !ready}>{t('createVote')}</button>
        </section>
      </form>
    </Page>
  )
}
