import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { emptySpot, fromDraft, isReady, SpotFields, toDraft } from '../components/SpotFields'
import { Field, LoadError, Loading, Page, useAction } from '../components/ui'
import { useI18n } from '../i18n'
import { addEvent, editEvent, loadClub, loadEvent, type ClubEvent } from '../lib/api'
import { toInputs } from '../lib/format'
import { useLive } from '../lib/useLive'
import { NoAccess } from './ClubPage'

export function NewEvent() {
  const { id = '' } = useParams()
  const { data, error, loading, retry } = useLive(`new-event:${id}`, '', () => loadClub(id))
  if (loading) return <Page title="" back={`/club/${id}`}><Loading /></Page>
  if (error) return <Page title="" back={`/club/${id}`}><LoadError error={error} retry={retry} /></Page>
  if (data?.me.role !== 'organizer') return <NoAccess />
  return <EventForm clubId={id} />
}

export function EditEvent() {
  const { id = '' } = useParams()
  const { data, error, loading, retry } = useLive(`edit-event:${id}`, '', () => loadEvent(id))
  if (loading) return <Page title="" back={`/event/${id}`}><Loading /></Page>
  if (error) return <Page title="" back={`/event/${id}`}><LoadError error={error} retry={retry} /></Page>
  if (data?.me.role !== 'organizer') return <NoAccess />
  return <EventForm clubId={data.event.club_id} event={data.event} />
}

function EventForm({ clubId, event }: { clubId: string; event?: ClubEvent }) {
  const { t } = useI18n()
  const navigate = useNavigate()
  const { busy, run } = useAction()
  const [title, setTitle] = useState(event?.title ?? '')
  // A vote on times opens this form with the winning time filled in.
  const planned = (useLocation().state as { startsAt?: string } | null)?.startsAt
  const [spot, setSpot] = useState(() => (event ? toDraft(event) : { ...emptySpot(), ...(planned && toInputs(new Date(planned))) }))
  const [notes, setNotes] = useState(event?.notes ?? '')
  const ready = title.trim() && isReady(spot)

  return (
    <Page title={t(event ? 'editEvent' : 'newEvent')} back={event ? `/event/${event.id}` : `/club/${clubId}`}>
      <form className="card" onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const values = { title: title.trim(), notes: notes.trim(), ...fromDraft(spot) }
          if (!event && Date.parse(values.starts_at) <= Date.now()) throw new Error('past_time')
          const id = event ? (await editEvent(event.id, values), event.id) : await addEvent(clubId, values)
          navigate(`/event/${id}`, { replace: true })
        })
      }}>
        <Field label={t('eventTitle')} placeholder={t('eventTitleExample')} maxLength={80} value={title} onChange={setTitle} />
        <SpotFields future={!event} value={spot} onChange={setSpot} />
        <label className="field">
          <span>{t('notes')}</span>
          <textarea dir="auto" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <button className="button primary" disabled={busy || !ready}>{t(event ? 'save' : 'createEvent')}</button>
      </form>
    </Page>
  )
}
