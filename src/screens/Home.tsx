import { Camera, Check, ChevronDown, Images, Navigation, Plus, RotateCcw } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MapView } from '../components/MapView'
import { Avatar, Button, DensityMeter, Segmented, Sheet, StatusChip, Wordmark, cx } from '../components/ui'
import { fmtDate, fmtDistance, fmtRange, fmtTime, plural, timeAgo } from '../lib/format'
import { distanceKm, getDeviceLocation } from '../lib/geo'
import { distanceOrigin, lastPhotoAt, sortSpots, type SortBy } from '../lib/spots'
import { eventById, memberCount, myCity, resetDemo, setLocation, spotEstimate, toast, updateProfile, useDb } from '../lib/store'
import type { Db, Spot, SpotStatus } from '../lib/types'

type Filter = 'all' | SpotStatus

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'needs_cleanup', label: 'Needs cleanup' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'cleaned', label: 'Cleaned' },
]

function SpotCard({ db, spot, distance }: { db: Db; spot: Spot; distance: string }) {
  const event = eventById(db, spot.eventId)
  const lead = spot.result?.afterPhoto ?? spot.photos[0]
  return (
    <Link to={`/spot/${spot.id}`} className="block overflow-hidden rounded-2xl border border-sand-300 bg-white active:bg-sand-100">
      <div className="relative bg-sand-200">
        {lead && <img src={lead.src} alt="" loading="lazy" className="aspect-[16/10] w-full object-cover" />}
        <div className="absolute top-3 left-3">
          <StatusChip status={spot.status} />
        </div>
        <span className="absolute right-3 bottom-3 flex items-center gap-1.5 rounded-full bg-ink/85 px-2.5 py-1 text-sm font-semibold text-white">
          <Images size={15} aria-hidden />
          {spot.photos.length + (spot.result?.afterPhoto ? 1 : 0)}
        </span>
      </div>
      <div className="p-4">
        <h3 className="text-xl font-bold">{spot.name}</h3>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-ink-2">
          {spot.status !== 'cleaned' && (
            <span className="text-ink">
              <DensityMeter density={spot.analysis.overallDensity} />
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <Navigation size={17} aria-hidden />
            {distance}
          </span>
        </div>
        <p className="mt-1.5 flex items-center gap-1.5 text-ink-2">
          <Camera size={17} aria-hidden />
          Photos taken {timeAgo(lastPhotoAt(spot))}
        </p>
        {spot.status === 'scheduled' && event && (
          <p className="mt-3 rounded-lg bg-sun-50 px-3 py-2 font-semibold">
            {fmtDate(event.startsAt)}, {fmtTime(event.startsAt)}
            <span className="font-normal">
              {' '}
              · {event.attendees.length} of {fmtRange(spotEstimate(db, spot).people)} people
            </span>
          </p>
        )}
        {spot.result && (
          <p className="mt-3 rounded-lg bg-leaf-50 px-3 py-2 font-semibold">
            {plural(spot.result.bags, 'bag')} collected
            <span className="font-normal"> · {plural(spot.result.people, 'person', 'people')}</span>
          </p>
        )}
      </div>
    </Link>
  )
}

export default function Home() {
  const db = useDb()
  const navigate = useNavigate()
  const city = myCity(db)
  const [sort, setSort] = useState<SortBy>('closest')
  const [filter, setFilter] = useState<Filter>('all')
  const [cityOpen, setCityOpen] = useState(false)
  const [demoOpen, setDemoOpen] = useState(false)

  // Ask for the device position once, quietly, so "closest" means closest to you.
  useEffect(() => {
    if (db.location) return
    let cancelled = false
    getDeviceLocation(6000).then((pos) => {
      if (pos && !cancelled) setLocation(pos)
    })
    return () => {
      cancelled = true
    }
  }, [db.location])

  const origin = distanceOrigin(db, city)
  const citySpots = useMemo(() => db.spots.filter((s) => s.cityId === city.id), [db.spots, city.id])
  const shown = useMemo(
    () => sortSpots(citySpots.filter((s) => filter === 'all' || s.status === filter), sort, origin.from),
    // origin.from is a fresh object each render; its coordinates are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [citySpots, filter, sort, origin.from.lat, origin.from.lng],
  )
  const markers = useMemo(
    () => shown.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, status: s.status, title: s.name })),
    [shown],
  )
  const count = (f: Filter) => (f === 'all' ? citySpots.length : citySpots.filter((s) => s.status === f).length)

  return (
    <>
      <header className="sticky top-0 z-20 flex min-h-16 items-center justify-between gap-3 border-b border-sand-200 bg-sand-50 px-4">
        <div>
          <Wordmark className="block text-xl leading-none" />
          <button
            type="button"
            onClick={() => setCityOpen(true)}
            className="-ml-1 flex min-h-9 items-center gap-1 rounded-lg px-1 text-lg font-bold active:bg-sand-200"
          >
            {city.name}
            <ChevronDown size={20} aria-hidden />
          </button>
        </div>
        {db.profile && (
          <Link to="/me" aria-label="Your profile" className="rounded-full">
            <Avatar who={db.profile} size={46} tick />
          </Link>
        )}
      </header>

      <MapView
        className="h-72 w-full"
        center={city}
        zoom={city.zoom}
        markers={markers}
        fit
        me={origin.isDevice ? db.location : null}
        onMarkerClick={(id) => navigate(`/spot/${id}`)}
      />

      <div className="px-4 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-2xl font-extrabold">Beaches near you</h1>
          <span className="text-ink-2">{plural(shown.length, 'spot')}</span>
        </div>

        <p className="mt-3 mb-1.5 text-sm font-semibold text-ink-2">Sort by</p>
        <Segmented
          label="Sort spots by"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'closest', label: 'Closest' },
            { value: 'trash', label: 'Most litter' },
            { value: 'newest', label: 'Newest' },
          ]}
        />

        <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={cx(
                'min-h-11 shrink-0 rounded-full border-2 px-4 font-semibold whitespace-nowrap',
                filter === f.value ? 'border-ink bg-ink text-white' : 'border-sand-300 bg-white text-ink',
              )}
            >
              {f.label} <span className={filter === f.value ? 'opacity-80' : 'text-ink-2'}>{count(f.value)}</span>
            </button>
          ))}
        </div>

        <ul className="mt-4 space-y-4">
          {shown.map((spot) => (
            <li key={spot.id}>
              <SpotCard db={db} spot={spot} distance={`${fmtDistance(distanceKm(origin.from, spot))} ${origin.suffix}`} />
            </li>
          ))}
        </ul>

        {shown.length === 0 && (
          <div className="mt-4 rounded-2xl border-2 border-dashed border-sand-300 p-6 text-center">
            <p className="text-lg font-bold">{citySpots.length ? 'Nothing in this list' : 'No spots here yet'}</p>
            <p className="mt-1 text-ink-2">
              {citySpots.length ? 'Try another filter.' : 'Seen litter on a beach? Be the first to report it.'}
            </p>
          </div>
        )}

        <div className="mt-8 flex items-center justify-between gap-3 rounded-xl border border-dashed border-sand-400 px-4 py-3">
          <p className="text-ink-2">Demo mode. All data is sample data.</p>
          <Button small variant="quiet" icon={<RotateCcw size={18} />} onClick={() => setDemoOpen(true)}>
            Reset
          </Button>
        </div>
      </div>

      {/* Main action, always in thumb reach */}
      <div className="pointer-events-none fixed bottom-[5.5rem] left-1/2 z-20 flex w-full max-w-[480px] -translate-x-1/2 justify-end px-4">
        <Link
          to="/report"
          className="pointer-events-auto flex min-h-14 items-center gap-2 rounded-full bg-sea-700 pr-6 pl-5 text-lg font-bold text-white shadow-[0_4px_14px_rgb(8_52_61/0.35)] active:bg-sea-800"
        >
          <Plus size={24} strokeWidth={2.75} aria-hidden />
          Report a spot
        </Link>
      </div>

      {cityOpen && (
        <Sheet title="Choose a community" onClose={() => setCityOpen(false)}>
          <ul className="space-y-2.5">
            {db.cities.map((c) => {
              const selected = c.id === city.id
              const spots = db.spots.filter((s) => s.cityId === c.id).length
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      updateProfile({ cityId: c.id })
                      setCityOpen(false)
                    }}
                    className={cx(
                      'flex min-h-16 w-full items-center gap-3 rounded-xl border-2 px-4 py-2 text-left',
                      selected ? 'border-sea-700 bg-sea-50' : 'border-sand-300 bg-white',
                    )}
                  >
                    <span className="flex-1">
                      <span className="block text-lg font-bold">{c.name}</span>
                      <span className="block text-ink-2">
                        {plural(memberCount(db, c), 'member')}, {spots ? plural(spots, 'spot') : 'no spots yet'}
                      </span>
                    </span>
                    {selected && <Check size={24} strokeWidth={3} className="text-sea-700" aria-label="Selected" />}
                  </button>
                </li>
              )
            })}
          </ul>
        </Sheet>
      )}

      {demoOpen && (
        <Sheet title="Demo mode" onClose={() => setDemoOpen(false)}>
          <p className="text-ink-2">Put the sample data back the way it started, ready to record a clean walkthrough.</p>
          <div className="mt-4 space-y-3">
            <Button
              onClick={() => {
                resetDemo(false)
                setDemoOpen(false)
                toast('Sample data restored.')
              }}
            >
              Reset the sample data
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                resetDemo(true)
                navigate('/welcome')
              }}
            >
              Start over from the welcome screen
            </Button>
          </div>
        </Sheet>
      )}
    </>
  )
}
