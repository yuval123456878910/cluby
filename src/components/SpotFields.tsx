import { lazy, Suspense, useState } from 'react'
import { useI18n } from '../i18n'
import type { Spot } from '../lib/api'
import { toInputs } from '../lib/format'
import type { Point } from './MapPicker'
import { Field, useToast } from './ui'

const MapPicker = lazy(() => import('./MapPicker'))

/** What the form holds while someone types. */
export type SpotDraft = { place: string; date: string; time: string; price: string; point: Point | null }

export const emptySpot = (from?: SpotDraft): SpotDraft => ({ place: '', date: from?.date ?? '', time: from?.time ?? '', price: '', point: null })
export const toDraft = (spot: Spot): SpotDraft => ({
  place: spot.place,
  ...toInputs(new Date(spot.starts_at)),
  price: spot.price === null ? '' : String(Number(spot.price)),
  point: spot.lat === null || spot.lng === null ? null : { lat: spot.lat, lng: spot.lng },
})
export const isReady = (d: SpotDraft) => Boolean(d.place.trim() && d.date && d.time)
export const fromDraft = (d: SpotDraft): Spot => ({
  place: d.place.trim(),
  starts_at: new Date(`${d.date}T${d.time}`).toISOString(),
  price: d.price === '' ? null : Number(d.price),
  lat: d.point?.lat ?? null,
  lng: d.point?.lng ?? null,
})

export function SpotFields({ value, onChange, future }: { value: SpotDraft; onChange: (value: SpotDraft) => void; future?: boolean }) {
  const { t } = useI18n()
  const toast = useToast()
  const [showMap, setShowMap] = useState(false)
  const [locating, setLocating] = useState(false)
  const set = (change: Partial<SpotDraft>) => onChange({ ...value, ...change })

  const locate = () => {
    if (!navigator.geolocation) return toast('error_location')
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false)
        set({ point: { lat: Number(coords.latitude.toFixed(6)), lng: Number(coords.longitude.toFixed(6)) } })
      },
      () => {
        setLocating(false)
        toast('error_location')
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    )
  }

  return (
    <>
      <Field label={t('place')} hint={t('placeHint')} maxLength={120} value={value.place} onChange={(place) => set({ place })} />
      <div className="map-choice">
        <button type="button" className="button" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>
          {t(showMap ? 'closeMap' : value.point ? 'changeOnMap' : 'chooseOnMap')}
        </button>
        {value.point && <p className="picked">{t('locationChosen')} <button type="button" className="link" onClick={() => set({ point: null })}>{t('clear')}</button></p>}
        {showMap && (
          <>
            <p className="muted">{t('mapHint')}</p>
            <Suspense fallback={<div className="map bone" />}>
              <MapPicker label={t('chooseOnMap')} value={value.point} onPick={(point) => set({ point })} />
            </Suspense>
            <button type="button" className="link" disabled={locating} onClick={locate}>{t('useMyLocation')}</button>
          </>
        )}
      </div>
      <DateTimeFields value={value} future={future} onChange={set} />
      <PriceField value={value.price} onChange={(price) => set({ price })} />
    </>
  )
}

export function DateTimeFields({ value, onChange, future }: {
  value: { date: string; time: string }; onChange: (change: { date?: string; time?: string }) => void; future?: boolean
}) {
  const { t } = useI18n()
  return (
    <div className="date-time">
      <Field label={t('date')} type="date" min={future ? toInputs(new Date()).date : undefined} value={value.date} onChange={(date) => onChange({ date })} />
      <Field label={t('time')} type="time" value={value.time} onChange={(time) => onChange({ time })} />
    </div>
  )
}

export function PriceField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useI18n()
  return (
    <Field label={t('price')} hint={t('priceHint')} type="number" inputMode="decimal" min="0" max="999999" step="0.01" required={false}
      value={value} onChange={onChange} />
  )
}
