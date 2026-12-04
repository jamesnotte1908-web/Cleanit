import { Check, ChevronRight, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'
import { LinkButton, Section, TopBar } from '../components/ui'
import { fmtDay, fmtMonth, fmtRange, fmtTime, fmtWeekday, plural, timeAgo } from '../lib/format'
import { isGoing, myCity, spotById, spotEstimate, useDb } from '../lib/store'

export default function Cleanups() {
  const db = useDb()
  const city = myCity(db)
  const events = db.events.filter((e) => e.cityId === city.id)
  const upcoming = events
    .filter((e) => spotById(db, e.spotId)?.status === 'scheduled')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  const past = db.spots
    .filter((s) => s.cityId === city.id && s.result)
    .sort((a, b) => b.result!.loggedAt.localeCompare(a.result!.loggedAt))
  const waiting = db.spots.filter((s) => s.cityId === city.id && s.status === 'needs_cleanup')

  return (
    <>
      <TopBar title={`Cleanups in ${city.name}`} />
      <div className="px-4 pt-1">
        <Section title="Coming up">
          {upcoming.length === 0 && (
            <div className="rounded-2xl border-2 border-dashed border-sand-300 p-5 text-center">
              <p className="text-lg font-bold">Nothing planned yet</p>
              <p className="mt-1 text-ink-2">Pick a spot that needs cleaning and set a date.</p>
            </div>
          )}
          <ul className="space-y-3">
            {upcoming.map((event) => {
              const spot = spotById(db, event.spotId)!
              const going = isGoing(event)
              return (
                <li key={event.id}>
                  <Link to={`/e/${event.id}`} className="flex gap-4 rounded-2xl border border-sand-300 bg-white p-4 active:bg-sand-100">
                    <div className="flex w-16 shrink-0 flex-col items-center justify-center rounded-xl bg-sun-100 py-2 text-center leading-tight">
                      <span className="text-sm font-semibold">{fmtWeekday(event.startsAt).slice(0, 3)}</span>
                      <span className="font-display text-3xl font-extrabold">{fmtDay(event.startsAt)}</span>
                      <span className="text-sm font-semibold">{fmtMonth(event.startsAt)}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-xl font-bold">{spot.name}</h3>
                      <p className="mt-0.5 text-ink-2">
                        {fmtTime(event.startsAt)} · {event.attendees.length} of {fmtRange(spotEstimate(db, spot).people)} people
                      </p>
                      <p className="mt-1 flex items-start gap-1.5 text-ink-2">
                        <MapPin size={17} className="mt-1 shrink-0" aria-hidden />
                        {event.meetingPoint}
                      </p>
                      {going && (
                        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-leaf-50 px-3 py-1 font-semibold text-leaf-700">
                          <Check size={17} strokeWidth={3} aria-hidden /> You are in
                        </p>
                      )}
                    </div>
                    <ChevronRight size={24} className="mt-1 shrink-0 text-ink-2" aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
        </Section>

        {waiting.length > 0 && (
          <Section title="Still need a date">
            <ul className="divide-y divide-sand-200 overflow-hidden rounded-2xl border border-sand-300 bg-white">
              {waiting.map((spot) => (
                <li key={spot.id} className="flex items-center gap-3 p-3">
                  <img src={spot.photos[0]?.src} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="leading-snug font-bold">{spot.name}</p>
                    <p className="text-ink-2">Needs {fmtRange(spotEstimate(db, spot).people)} people</p>
                  </div>
                  <LinkButton to={`/spot/${spot.id}/plan`} small variant="secondary">
                    Plan
                  </LinkButton>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {past.length > 0 && (
          <Section title="Done">
            <ul className="space-y-3">
              {past.map((spot) => (
                <li key={spot.id}>
                  <Link to={`/spot/${spot.id}`} className="flex items-center gap-4 rounded-2xl border border-sand-300 bg-white p-3 active:bg-sand-100">
                    <img src={spot.result!.afterPhoto?.src ?? spot.photos[0]?.src} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-bold">{spot.name}</h3>
                      <p className="text-ink-2">
                        {plural(spot.result!.bags, 'bag')} · {plural(spot.result!.people, 'person', 'people')}
                      </p>
                      <p className="text-ink-2">{timeAgo(spot.result!.loggedAt)}</p>
                    </div>
                    <ChevronRight size={24} className="shrink-0 text-ink-2" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  )
}
