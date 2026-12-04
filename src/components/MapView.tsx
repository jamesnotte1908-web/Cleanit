import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import type { SpotStatus } from '../lib/types'
import { cx } from './ui'

export interface MapMarker {
  id: string
  lat: number
  lng: number
  status?: SpotStatus
  title?: string
}

const PIN_COLOR: Record<SpotStatus, string> = {
  needs_cleanup: '#c8401f',
  scheduled: '#e9a91f',
  cleaned: '#2f7d4f',
}

/* Status is carried by the glyph as well as the colour. */
const PIN_GLYPH: Record<SpotStatus, string> = {
  needs_cleanup: '<path d="M16 9.5v7.5" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="21.5" r="1.8" fill="#fff"/>',
  scheduled: '<rect x="10" y="10.5" width="12" height="11" rx="2" fill="none" stroke="#102a33" stroke-width="2.4"/><path d="M10 14.5h12" stroke="#102a33" stroke-width="2.4"/>',
  cleaned: '<path d="M10.5 16l4 4 7-8" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
}

function pinIcon(status: SpotStatus | undefined, big: boolean) {
  const fill = status ? PIN_COLOR[status] : '#0b5c6b'
  const glyph = status ? PIN_GLYPH[status] : '<circle cx="16" cy="15.5" r="5" fill="#fff"/>'
  const w = big ? 46 : 38
  const h = Math.round(w * 1.25)
  return L.divIcon({
    className: 'pin',
    iconSize: [w, h],
    iconAnchor: [w / 2, h - 2],
    html: `<svg viewBox="0 0 32 40" width="${w}" height="${h}" aria-hidden="true"><path d="M16 38.5C16 38.5 3 25 3 15.2 3 8 8.8 2.5 16 2.5S29 8 29 15.2C29 25 16 38.5 16 38.5z" fill="${fill}" stroke="#fff" stroke-width="2.5"/>${glyph}</svg>`,
  })
}

interface Props {
  center: { lat: number; lng: number }
  zoom: number
  markers?: MapMarker[]
  onMarkerClick?: (id: string) => void
  /** Picker mode: one movable pin. Tap the map or drag the pin to place it. */
  pick?: { lat: number; lng: number } | null
  onPick?: (pos: { lat: number; lng: number }) => void
  /** Blue dot for the device position. */
  me?: { lat: number; lng: number } | null
  /** Frame all markers instead of using center and zoom. */
  fit?: boolean
  interactive?: boolean
  className?: string
}

export function MapView({ center, zoom, markers, onMarkerClick, pick, onPick, me, fit, interactive = true, className }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const pickMarker = useRef<L.Marker | null>(null)
  const meMarker = useRef<L.CircleMarker | null>(null)
  const handlers = useRef({ onMarkerClick, onPick })
  handlers.current = { onMarkerClick, onPick }
  // No tiles (offline, or a host that blocks them): pins still work, so say why the background is plain.
  const [noTiles, setNoTiles] = useState(false)

  useEffect(() => {
    if (!box.current) return
    const m = L.map(box.current, {
      center: [center.lat, center.lng],
      zoom,
      zoomControl: false,
      dragging: interactive,
      touchZoom: interactive,
      scrollWheelZoom: false,
      doubleClickZoom: interactive,
      boxZoom: false,
      keyboard: interactive,
    })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    })
      .on('tileerror', () => setNoTiles(true))
      .on('tileload', () => setNoTiles(false))
      .addTo(m)
    if (interactive) L.control.zoom({ position: 'bottomright' }).addTo(m)
    layer.current = L.layerGroup().addTo(m)
    m.on('click', (e) => handlers.current.onPick?.({ lat: e.latlng.lat, lng: e.latlng.lng }))
    map.current = m
    // The box can change size after first paint (fonts, sheets); let Leaflet catch up.
    const observer = new ResizeObserver(() => m.invalidateSize())
    observer.observe(box.current)
    return () => {
      observer.disconnect()
      m.remove()
      map.current = null
      pickMarker.current = null
      meMarker.current = null
    }
    // Created once; later changes are handled by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // What the map should show: every marker when fitting, otherwise the given centre.
  const frameKey = fit && markers?.length ? markers.map((m) => `${m.lat},${m.lng}`).join('|') : ''
  useEffect(() => {
    const m = map.current
    if (!m) return
    if (frameKey) {
      const points = frameKey.split('|').map((pair) => pair.split(',').map(Number) as [number, number])
      m.fitBounds(L.latLngBounds(points), { padding: [44, 44], maxZoom: 14, animate: false })
    } else {
      m.setView([center.lat, center.lng], zoom, { animate: false })
    }
  }, [center.lat, center.lng, zoom, frameKey])

  useEffect(() => {
    const group = layer.current
    if (!group) return
    group.clearLayers()
    for (const marker of markers ?? []) {
      L.marker([marker.lat, marker.lng], {
        icon: pinIcon(marker.status, false),
        title: marker.title,
        keyboard: true,
      })
        .on('click', () => handlers.current.onMarkerClick?.(marker.id))
        .addTo(group)
    }
  }, [markers])

  useEffect(() => {
    const m = map.current
    if (!m) return
    if (!pick) {
      pickMarker.current?.remove()
      pickMarker.current = null
      return
    }
    if (!pickMarker.current) {
      pickMarker.current = L.marker([pick.lat, pick.lng], { icon: pinIcon(undefined, true), draggable: true })
        .on('dragend', (e) => {
          const pos = (e.target as L.Marker).getLatLng()
          handlers.current.onPick?.({ lat: pos.lat, lng: pos.lng })
        })
        .addTo(m)
    } else {
      pickMarker.current.setLatLng([pick.lat, pick.lng])
    }
  }, [pick])

  useEffect(() => {
    const m = map.current
    if (!m) return
    meMarker.current?.remove()
    meMarker.current = me
      ? L.circleMarker([me.lat, me.lng], { radius: 8, color: '#fff', weight: 3, fillColor: '#1d6fd1', fillOpacity: 1 }).addTo(m)
      : null
  }, [me])

  return (
    <div className={cx('map-box relative', className)}>
      <div ref={box} className="h-full w-full" />
      {noTiles && (
        <p className="pointer-events-none absolute bottom-2 left-2 z-[500] rounded-md bg-white/90 px-2 py-1 text-sm text-ink-2">
          Map background needs an internet connection
        </p>
      )}
    </div>
  )
}
