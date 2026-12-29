import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { DateTimeFields, emptySpot, fromDraft, isReady, PriceField, SpotFields, type SpotDraft } from '../components/SpotFields'
import { Field, LoadError, Loading, Page, useAction } from '../components/ui'
import { useI18n } from '../i18n'
import { createPoll, loadClub, type OptionDetails, type PollKind } from '../lib/api'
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

const KINDS: PollKind[] = ['place', 'time', 'food', 'other']

// The draft's "place" field holds the text of any option that has one.
const optionReady = (kind: PollKind, d: SpotDraft) =>
  kind === 'place' ? isReady(d) : kind === 'time' ? Boolean(d.date && d.time) : Boolean(d.place.trim())
const optionDetails = (kind: PollKind, d: SpotDraft): OptionDetails =>
  kind === 'place' ? fromDraft(d)
    : kind === 'time' ? { starts_at: new Date(`${d.date}T${d.time}`).toISOString() }
    : { label: d.place.trim(), price: d.price === '' ? null : Number(d.price) }

function PollForm({ clubId }: { clubId: string }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { busy, run } = useAction()
  const nextKey = useRef(2)
  const [kind, setKind] = useState<PollKind>('place')
  const [title, setTitle] = useState('')
  const [options, setOptions] = useState(() => [0, 1].map((key) => ({ key, spot: emptySpot() })))
  const [closes, setCloses] = useState({ date: '', time: '' })
  const [hide, setHide] = useState(false)
  const ready = title.trim() && closes.date && closes.time && options.every((o) => optionReady(kind, o.spot))

  // In a vote on places, the first place's date and time fill the others until they get their own.
  const change = (index: number, spot: SpotDraft) => setOptions((old) => {
    const before = old[index].spot
    return old.map((o, i) => {
      if (i === index) return { ...o, spot }
      if (index !== 0 || kind !== 'place') return o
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
            title: title.trim(), hideVotes: hide, kind, options: options.map((o) => optionDetails(kind, o.spot)),
            closesAt: new Date(`${closes.date}T${closes.time}`).toISOString(),
          })
          navigate(`/vote/${poll}`, { replace: true })
        })
      }}>
        <section className="card">
          <h2 id="kind">{t('voteKind')}</h2>
          <div className="kinds" role="group" aria-labelledby="kind">
            {KINDS.map((k) => (
              <button key={k} type="button" className="button choice" aria-pressed={kind === k} onClick={() => setKind(k)}>{t(`kind_${k}`)}</button>
            ))}
          </div>
          <Field label={t('voteTitle')} placeholder={t(`voteTitle_${kind}`)} maxLength={80} value={title} onChange={setTitle} />
        </section>
        {options.map((option, i) => (
          <fieldset className="card" key={option.key}>
            <legend>{t('optionNumber', { n: i + 1 })}</legend>
            {kind === 'place' ? <SpotFields future value={option.spot} onChange={(spot) => change(i, spot)} />
              : kind === 'time' ? <DateTimeFields future value={option.spot} onChange={(part) => change(i, { ...option.spot, ...part })} />
              : (
                <>
                  <Field label={t('optionText')} placeholder={t(`optionExample_${kind}`)} maxLength={120} value={option.spot.place} onChange={(place) => change(i, { ...option.spot, place })} />
                  <PriceField value={option.spot.price} onChange={(price) => change(i, { ...option.spot, price })} />
                </>
              )}
            {options.length > 2 && <button type="button" className="link danger" onClick={() => setOptions(options.filter((o) => o !== option))}>{t('removeOption')}</button>}
          </fieldset>
        ))}
        {options.length < 6 && (
          <button type="button" className="button" onClick={() => setOptions([...options, { key: nextKey.current++, spot: emptySpot(kind === 'place' ? options[0].spot : undefined) }])}>{t('addOption')}</button>
        )}
        <section className="card">
          <h2>{t('votingCloses')}</h2>
          <DateTimeFields future value={closes} onChange={(part) => setCloses({ ...closes, ...part })} />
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
