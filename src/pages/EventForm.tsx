import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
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
  const start = event ? toInputs(new Date(event.starts_at)) : { date: '', time: '' }
  const [title, setTitle] = useState(event?.title ?? '')
  const [date, setDate] = useState(start.date)
  const [time, setTime] = useState(start.time)
  const [place, setPlace] = useState(event?.place ?? '')
  const [notes, setNotes] = useState(event?.notes ?? '')
  const ready = title.trim() && date && time && place.trim()

  return (
    <Page title={t(event ? 'editEvent' : 'newEvent')} back={event ? `/event/${event.id}` : `/club/${clubId}`}>
      <form className="card" onSubmit={(e) => {
        e.preventDefault()
        void run(async () => {
          const startsAt = new Date(`${date}T${time}`)
          if (!event && startsAt.getTime() <= Date.now()) throw new Error('past_time')
          const values = { title: title.trim(), starts_at: startsAt.toISOString(), place: place.trim(), notes: notes.trim() }
          const id = event ? (await editEvent(event.id, values), event.id) : await addEvent(clubId, values)
          navigate(`/event/${id}`, { replace: true })
        })
      }}>
        <Field label={t('eventTitle')} placeholder={t('eventTitleExample')} maxLength={80} value={title} onChange={setTitle} />
        <div className="date-time">
          <Field label={t('date')} type="date" min={event ? undefined : toInputs(new Date()).date} value={date} onChange={setDate} />
          <Field label={t('time')} type="time" value={time} onChange={setTime} />
        </div>
        <Field label={t('place')} hint={t('placeHint')} maxLength={120} value={place} onChange={setPlace} />
        <label className="field">
          <span>{t('notes')}</span>
          <textarea dir="auto" rows={3} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <button className="button primary" disabled={busy || !ready}>{t(event ? 'save' : 'createEvent')}</button>
      </form>
    </Page>
  )
}
