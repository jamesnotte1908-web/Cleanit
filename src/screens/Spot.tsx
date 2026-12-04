import { CalendarPlus, Camera, ChevronDown, CircleCheck, ClipboardCheck, EyeOff, TrendingDown, TrendingUp, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { BriefCard } from '../components/BriefCard'
import { MapView } from '../components/MapView'
import { Avatar, DensityMeter, LinkButton, Section, Sheet, StatusChip, Stepper, TopBar, VerifiedTick } from '../components/ui'
import { estimateSteps } from '../lib/brief'
import { compareToEstimate } from '../lib/estimate'
import { fmtDateLong, fmtNum, fmtRange, fmtTime, plural, timeAgo } from '../lib/format'
import { eventById, person, setSpotWidth, spotById, spotEstimate, useDb } from '../lib/store'
import type { Photo, PhotoAnalysis, Spot } from '../lib/types'

const CONFIDENCE_LABEL = { high: 'Sure', medium: 'Fairly sure', low: 'Not sure' } as const

function PhotoDetails({ photo, result }: { photo: Photo; result?: PhotoAnalysis }) {
  return (
    <div>
      <img src={photo.src} alt="" className="w-full rounded-xl" />
      <p className="mt-3 flex items-center gap-2 text-ink-2">
        <Camera size={18} aria-hidden />
        Taken {timeAgo(photo.takenAt)}, {fmtTime(photo.takenAt)}
      </p>
      {result && !result.usable && (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-sand-200 p-3 font-semibold">
          <EyeOff size={20} className="mt-0.5 shrink-0" aria-hidden />
          Not used for the estimate. {result.note}
        </p>
      )}
      {result?.usable && (
        <dl className="mt-3 divide-y divide-sand-200 border-y border-sand-200">
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Litter level</dt>
            <dd>
              <DensityMeter density={result.density} />
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">Items you can see</dt>
            <dd className="font-semibold">about {result.itemsVisibleEstimate}</dd>
          </div>
          {result.types.length > 0 && (
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="text-ink-2">Types</dt>
              <dd className="text-right font-semibold">{result.types.join(', ')}</dd>
            </div>
          )}
          {result.hazards.length > 0 && (
            <div className="flex items-start justify-between gap-4 py-3">
              <dt className="text-ink-2">Hazards</dt>
              <dd className="text-right font-semibold text-coral-700">{result.hazards.join(', ')}</dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-4 py-3">
            <dt className="text-ink-2">How sure</dt>
            <dd className="font-semibold">{CONFIDENCE_LABEL[result.confidence]}</dd>
          </div>
        </dl>
      )}
      {result?.usable && <p className="mt-3">{result.note}</p>}
      <p className="mt-3 text-sm text-ink-2">Only litter that is visible in the photo is counted. Nothing buried or out of frame.</p>
    </div>
  )
}

function Results({ spot }: { spot: Spot }) {
  const result = spot.result!
  const est = result.estimate
  const verdict = compareToEstimate(est, result.bags)
  const rows = [
    { label: 'People', estimated: fmtRange(est.people), actual: fmtNum(result.people) },
    { label: 'Hours', estimated: fmtRange(est.hours), actual: fmtNum(result.hours) },
    { label: 'Bags', estimated: fmtRange(est.bags), actual: fmtNum(result.bags) },
  ]
  const VerdictIcon = verdict === 'inside' ? CircleCheck : verdict === 'over' ? TrendingUp : TrendingDown
  return (
    <section className="overflow-hidden rounded-2xl border-2 border-ink bg-white">
      <div className="bg-leaf-50 px-4 py-3">
        <h2 className="text-2xl font-extrabold">Cleaned up</h2>
        <p className="text-ink-2">
          {fmtDateLong(result.loggedAt)} · {plural(result.bags, 'bag')}
          {result.weightKg ? `, ${fmtNum(result.weightKg)} kg` : ''}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-0.5 bg-white">
        {[
          { label: 'Before', src: spot.photos[0]?.src },
          { label: 'After', src: result.afterPhoto?.src },
        ].map((side) => (
          <figure key={side.label} className="relative bg-sand-200">
            {side.src ? (
              <img src={side.src} alt="" className="aspect-square w-full object-cover" />
            ) : (
              <div className="flex aspect-square items-center justify-center p-3 text-center text-ink-2">No after photo</div>
            )}
            <figcaption className="absolute top-2 left-2 rounded-full bg-ink/85 px-3 py-1 text-sm font-bold text-white">{side.label}</figcaption>
          </figure>
        ))}
      </div>

      <table className="w-full text-left">
        <caption className="px-4 pt-4 pb-1 text-left text-lg font-bold">Estimate and what happened</caption>
        <thead>
          <tr className="text-sm text-ink-2">
            <th className="px-4 py-2 font-semibold" scope="col">
              <span className="sr-only">Measure</span>
            </th>
            <th className="px-2 py-2 text-right font-semibold" scope="col">
              Estimated
            </th>
            <th className="px-4 py-2 text-right font-semibold" scope="col">
              Actual
            </th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map((row) => (
            <tr key={row.label} className="border-t border-sand-200">
              <th className="px-4 py-3 font-semibold" scope="row">
                {row.label}
              </th>
              <td className="px-2 py-3 text-right text-ink-2">{row.estimated}</td>
              <td className="px-4 py-3 text-right font-display text-xl font-bold">{row.actual}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="flex items-start gap-2 border-t border-sand-200 px-4 py-3">
        <VerdictIcon size={20} className="mt-0.5 shrink-0 text-sea-700" aria-hidden />
        <span>
          {verdict === 'inside' && 'The bags landed inside the estimate.'}
          {verdict === 'over' && 'More bags than estimated.'}
          {verdict === 'under' && 'Fewer bags than estimated.'}{' '}
          <span className="text-ink-2">Every logged cleanup makes the next estimate better.</span>
        </span>
      </p>
    </section>
  )
}

export default function SpotScreen() {
  const db = useDb()
  const { id } = useParams()
  const spot = spotById(db, id)
  const [openPhoto, setOpenPhoto] = useState<number | null>(null)
  const [howOpen, setHowOpen] = useState(false)

  if (!spot) return <Navigate to="/" replace />

  const estimate = spotEstimate(db, spot)
  const event = eventById(db, spot.eventId)
  const reporter = person(db, spot.reportedBy)
  const unusable = spot.analysis.photos.filter((p) => !p.usable).length

  return (
    <>
      <TopBar back="/" title={spot.name} />

      <div className="px-4 pt-4 pb-32">
        <div className="mb-3 flex items-center justify-between gap-3">
          <StatusChip status={spot.status} />
          <span className="flex items-center gap-1.5 text-ink-2">
            <Avatar who={reporter} size={24} />
            {reporter.firstName}
            {reporter.verified && <VerifiedTick size={16} />}
            <span aria-hidden>·</span> {timeAgo(spot.reportedAt)}
          </span>
        </div>

        {/* The photos, with what was seen in each */}
        <ul className="no-scrollbar -mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1">
          {spot.photos.map((photo, i) => {
            const result = spot.analysis.photos[i]
            return (
              <li key={photo.id} className="w-[44%] shrink-0 snap-start">
                <button type="button" onClick={() => setOpenPhoto(i)} className="block w-full overflow-hidden rounded-xl border border-sand-300 bg-white text-left">
                  <img src={photo.src} alt={`Photo ${i + 1}`} className="aspect-[4/3] w-full object-cover" />
                  <span className="block px-2.5 py-2 text-sm">
                    {result?.usable === false ? (
                      <span className="font-semibold text-ink-2">Not usable</span>
                    ) : (
                      <DensityMeter density={result?.density ?? 'none'} />
                    )}
                    <span className="block text-ink-2">{timeAgo(photo.takenAt)}</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
        {unusable > 0 && (
          <p className="mt-2 flex items-center gap-2 text-ink-2">
            <TriangleAlert size={18} aria-hidden />
            {plural(unusable, 'photo')} could not be used. Tap to see why.
          </p>
        )}

        <div className="mt-4 space-y-4">
          {spot.result && <Results spot={spot} />}
          <BriefCard spot={spot} estimate={spot.result?.estimate ?? estimate} event={spot.status === 'scheduled' ? event : undefined} />
        </div>

        {spot.status !== 'cleaned' && (
          <div className="mt-4 overflow-hidden rounded-2xl border border-sand-300 bg-white">
            <button
              type="button"
              onClick={() => setHowOpen(!howOpen)}
              aria-expanded={howOpen}
              className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left text-lg font-bold"
            >
              How we estimated this
              <ChevronDown size={24} className={howOpen ? 'rotate-180 transition-transform' : 'transition-transform'} aria-hidden />
            </button>
            {howOpen && (
              <div className="border-t border-sand-200 px-4 pt-3 pb-4">
                <ol className="space-y-3">
                  {estimateSteps(estimate).map((step, i) => (
                    <li key={step.label} className="flex gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sea-100 text-sm font-bold text-sea-800">{i + 1}</span>
                      <span>
                        <span className="font-bold">{step.label}. </span>
                        {step.detail}.
                      </span>
                    </li>
                  ))}
                </ol>
                <div className="mt-5 rounded-xl bg-sand-100 p-4">
                  <p className="mb-3 font-semibold">How wide is the littered strip?</p>
                  <Stepper label="width in metres" value={spot.widthM} step={5} min={5} max={50} unit="m" onChange={(w) => setSpotWidth(spot.id, w)} />
                </div>
                <p className="mt-4 text-sm text-ink-2">
                  These are starting guesses, not measurements. The pace (bags per person per hour) is updated by every cleanup
                  logged in TideCrew, {plural(db.calibration.samples, 'cleanup')} so far.
                </p>
              </div>
            )}
          </div>
        )}

        <Section title="Where it is">
          <MapView className="h-48 w-full overflow-hidden rounded-2xl border border-sand-300" center={spot} zoom={15} markers={[{ id: spot.id, lat: spot.lat, lng: spot.lng, status: spot.status }]} interactive={false} />
          {spot.note && <p className="mt-3 rounded-xl bg-sand-100 p-3">“{spot.note}”</p>}
        </Section>
      </div>

      {spot.status !== 'cleaned' && (
        <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 border-t-2 border-sand-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {spot.status === 'needs_cleanup' && (
            <LinkButton to={`/spot/${spot.id}/plan`} icon={<CalendarPlus size={22} />}>
              Plan a cleanup
            </LinkButton>
          )}
          {spot.status === 'scheduled' && event && (
            <div className="flex gap-2.5">
              <LinkButton to={`/e/${event.id}`} className="flex-1">
                Cleanup page
              </LinkButton>
              <LinkButton to={`/spot/${spot.id}/log`} variant="secondary" className="flex-1" icon={<ClipboardCheck size={20} />}>
                Log results
              </LinkButton>
            </div>
          )}
        </div>
      )}

      {openPhoto !== null && (
        <Sheet title={`Photo ${openPhoto + 1} of ${spot.photos.length}`} onClose={() => setOpenPhoto(null)}>
          <PhotoDetails photo={spot.photos[openPhoto]} result={spot.analysis.photos[openPhoto]} />
        </Sheet>
      )}
    </>
  )
}
