import { Check, Clock, MapPin, TriangleAlert } from 'lucide-react'
import { DENSITY_ORDER } from '../lib/analyze'
import { SAFETY_RULE, gearList } from '../lib/brief'
import { fmtDateLong, fmtRange, fmtTime } from '../lib/format'
import type { CleanupEvent, Estimate, Spot } from '../lib/types'
import { DensityMeter, Wave, Wordmark } from './ui'

/** A, B and C -> "a, b and c". */
function listWords(items: string[]): string {
  const lower = items.map((t) => t.toLowerCase())
  if (lower.length <= 1) return lower.join('')
  return `${lower.slice(0, -1).join(', ')} and ${lower[lower.length - 1]}`
}

function BigNumber({ value, unit }: { value: string; unit: string }) {
  return (
    <div className="px-1 py-4 text-center">
      <div className="font-display text-[1.8rem] leading-none font-extrabold tracking-tight">{value}</div>
      <div className="mt-1.5 text-base font-semibold text-ink-2">{unit}</div>
    </div>
  )
}

/**
 * The cleanup brief. This is the screen people screenshot into a group chat,
 * so it has to make sense on its own with nothing else around it.
 */
export function BriefCard({ spot, estimate, event }: { spot: Spot; estimate: Estimate; event?: CleanupEvent }) {
  const analysis = spot.analysis
  // Lead with the photo that shows the most litter.
  const lead = spot.photos.reduce(
    (best, photo, i) => {
      const level = DENSITY_ORDER.indexOf(analysis.photos[i]?.density ?? 'none')
      return level > best.level ? { level, src: photo.src } : best
    },
    { level: -1, src: spot.photos[0]?.src },
  )

  return (
    <article className="overflow-hidden rounded-2xl border-2 border-ink bg-white">
      <div className="relative bg-sea-900">
        {lead.src && <img src={lead.src} alt="" className="h-44 w-full object-cover" />}
        <div className="absolute inset-0 bg-sea-900/60" />
        <div className="absolute inset-0 flex flex-col justify-between p-4 text-white">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-white px-3 py-1 text-sm font-bold text-ink">Cleanup brief</span>
            <Wordmark className="text-lg text-white [&>span]:text-sea-200" />
          </div>
          <div>
            <h2 className="text-[1.65rem] font-extrabold">{spot.name}</h2>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-base">
              <DensityMeter density={analysis.overallDensity} onDark />
              <span>{spot.lengthM} m of beach</span>
            </p>
          </div>
        </div>
      </div>

      {event && (
        <div className="space-y-1 border-b-2 border-ink bg-sun-100 px-4 py-3">
          <p className="flex items-center gap-2 text-lg font-bold">
            <Clock size={20} className="shrink-0" aria-hidden />
            {fmtDateLong(event.startsAt)}, {fmtTime(event.startsAt)}
          </p>
          <p className="flex items-start gap-2">
            <MapPin size={20} className="mt-0.5 shrink-0" aria-hidden />
            <span>Meet at: {event.meetingPoint}</span>
          </p>
        </div>
      )}

      <div className="grid grid-cols-3 divide-x-2 divide-sand-200">
        <BigNumber value={fmtRange(estimate.people)} unit="people" />
        <BigNumber value={fmtRange(estimate.hours)} unit="hours" />
        <BigNumber value={fmtRange(estimate.bags)} unit="bags" />
      </div>
      <Wave className="text-sand-300" />

      <div className="space-y-4 p-4">
        {analysis.dominantTypes.length > 0 && (
          <div>
            <h3 className="text-lg font-bold">What is there</h3>
            <p className="mt-0.5">Mostly {listWords(analysis.dominantTypes)}.</p>
          </div>
        )}

        <div>
          <h3 className="text-lg font-bold">What to bring</h3>
          <ul className="mt-1.5 space-y-1.5">
            {gearList(analysis, estimate).map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <Check size={20} strokeWidth={3} className="mt-0.5 shrink-0 text-sea-700" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border-2 border-coral-600 bg-coral-50 p-3">
          <p className="flex items-center gap-2 font-bold text-coral-700">
            <TriangleAlert size={20} className="shrink-0" aria-hidden />
            {analysis.hazards.length > 0 ? `Seen in the photos: ${listWords(analysis.hazards)}` : 'Stay safe'}
          </p>
          <p className="mt-1 text-[0.95rem]">{SAFETY_RULE}</p>
        </div>

        <p className="text-sm text-ink-2">Early estimate, improves with every logged cleanup.</p>
      </div>
    </article>
  )
}
