import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { useEffect, useRef } from 'react'

export type Point = { lat: number; lng: number }
const ISRAEL: L.LatLngTuple = [31.8, 35]

export default function MapPicker({ value, onPick, label }: { value: Point | null; onPick: (point: Point) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const pin = useRef<L.CircleMarker | null>(null)
  const pick = useRef(onPick)
  pick.current = onPick

  useEffect(() => {
    const m = L.map(box.current!, { center: ISRAEL, zoom: 8 })
    map.current = m
    // OpenStreetMap needs to know which site is asking; this sends the site's name, never the page.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap', referrerPolicy: 'strict-origin-when-cross-origin',
    }).addTo(m)
    m.on('click', (e) => {
      const { lat, lng } = e.latlng.wrap()
      pick.current({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) })
    })
    return () => {
      m.remove()
      map.current = null
      pin.current = null
    }
  }, [])

  const lat = value?.lat
  const lng = value?.lng
  useEffect(() => {
    const m = map.current
    if (!m) return
    pin.current?.remove()
    pin.current = null
    if (lat === undefined || lng === undefined) return
    pin.current = L.circleMarker([lat, lng], { radius: 11, weight: 4, color: '#fff', fillColor: '#1d4ed8', fillOpacity: 1 }).addTo(m)
    if (m.getZoom() < 13) m.setView([lat, lng], 15)
    else m.panTo([lat, lng])
  }, [lat, lng])

  return <div className="map" dir="ltr" ref={box} role="application" aria-label={label} />
}
