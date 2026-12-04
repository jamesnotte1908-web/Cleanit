import { CircleCheck, TrendingDown, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Section, Segmented, TopBar } from '../components/ui'
import { DEFAULT_BAGS_PER_PERSON_HOUR, compareToEstimate } from '../lib/estimate'
import { fmtNum, fmtRange, plural, timeAgo } from '../lib/format'
import { myCity, useDb } from '../lib/store'

type Scope = 'mine' | 'all'

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-2xl border border-sand-300 bg-white p-4">
      <div className="font-display text-3xl font-extrabold">{value}</div>
      <div className="mt-0.5 text-ink-2">{label}</div>
    </div>
  )
}

const VERDICT = {
  inside: { Icon: CircleCheck, text: 'Inside the estimate' },
  over: { Icon: TrendingUp, text: 'More than estimated' },
  under: { Icon: TrendingDown, text: 'Fewer than estimated' },
} as const

export default function Impact() {
  const db = useDb()
  const city = myCity(db)
  const [scope, setScope] = useState<Scope>('mine')

  const cleaned = db.spots
    .filter((s) => s.result && (scope === 'all' || s.cityId === city.id))
    .sort((a, b) => b.result!.loggedAt.localeCompare(a.result!.loggedAt))
  const total = cleaned.reduce(
    (sum, s) => ({
      bags: sum.bags + s.result!.bags,
      hours: sum.hours + s.result!.people * s.result!.hours,
      metres: sum.metres + s.lengthM,
      kg: sum.kg + (s.result!.weightKg ?? 0),
      weighed: sum.weighed + (s.result!.weightKg ? 1 : 0),
    }),
    { bags: 0, hours: 0, metres: 0, kg: 0, weighed: 0 },
  )
  const inside = cleaned.filter((s) => compareToEstimate(s.result!.estimate, s.result!.bags) === 'inside').length
  // One shared scale for every row, so bars can be compared down the list.
  const scaleMax = Math.max(1, ...cleaned.map((s) => Math.max(s.result!.estimate.bags.high, s.result!.bags))) * 1.08
  const pct = (bags: number) => `${(bags / scaleMax) * 100}%`
  const pace = db.calibration.bagsPerPersonHour

  return (
    <>
      <TopBar title="Impact" />
      <div className="px-4 pt-4">
        <Segmented
          label="Show impact for"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'mine', label: city.name },
            { value: 'all', label: 'All communities' },
          ]}
        />

        {cleaned.length === 0 ? (
          <div className="mt-5 rounded-2xl border-2 border-dashed border-sand-300 p-6 text-center">
            <p className="text-lg font-bold">No cleanups logged here yet</p>
            <p className="mt-1 text-ink-2">Results show up here after the first one.</p>
          </div>
        ) : (
          <>
            <div className="mt-5 rounded-2xl bg-sea-800 p-5 text-white">
              <p className="text-sea-100">Bags of litter off the beach</p>
              <p className="font-display text-6xl leading-none font-extrabold">{fmtNum(total.bags)}</p>
              <p className="mt-2 text-sea-100">from {plural(cleaned.length, 'cleanup')}</p>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Tile value={fmtNum(Math.round(total.hours))} label="volunteer hours" />
              <Tile value={`${fmtNum(total.metres)} m`} label="of beach cleaned" />
              {total.weighed > 0 && (
                <div className="col-span-2">
                  <Tile value={`${fmtNum(total.kg)} kg`} label={`weighed at ${total.weighed} of ${plural(cleaned.length, 'cleanup')}`} />
                </div>
              )}
            </div>

            <Section title="How close were the estimates?">
              <p className="text-lg">
                <span className="font-bold">
                  {inside} of {cleaned.length}
                </span>{' '}
                {cleaned.length === 1 ? 'cleanup' : 'cleanups'} landed inside the estimated number of bags.
              </p>
              <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-ink-2">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-7 rounded-full bg-sea-200" aria-hidden /> Estimated bags
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-sea-800" aria-hidden /> Actual bags
                </span>
              </p>
              <ul className="mt-3 divide-y divide-sand-200 overflow-hidden rounded-2xl border border-sand-300 bg-white">
                {cleaned.map((s) => {
                  const r = s.result!
                  const verdict = VERDICT[compareToEstimate(r.estimate, r.bags)]
                  return (
                    <li key={s.id}>
                      <Link to={`/spot/${s.id}`} className="block p-4 active:bg-sand-100">
                        <div className="flex items-baseline justify-between gap-3">
                          <h3 className="truncate text-lg font-bold">{s.name}</h3>
                          <span className="shrink-0 text-sm text-ink-2">{timeAgo(r.loggedAt)}</span>
                        </div>
                        <div
                          className="relative mt-3 h-5"
                          role="img"
                          aria-label={`Estimated ${r.estimate.bags.low} to ${r.estimate.bags.high} bags, actual ${r.bags}`}
                          title={`Estimated ${fmtRange(r.estimate.bags)} bags, actual ${r.bags}`}
                        >
                          <span className="absolute inset-x-0 top-1/2 h-px bg-sand-200" />
                          <span
                            className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full bg-sea-200"
                            style={{ left: pct(r.estimate.bags.low), width: `calc(${pct(r.estimate.bags.high)} - ${pct(r.estimate.bags.low)})` }}
                          />
                          <span
                            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sea-800 ring-2 ring-white"
                            style={{ left: pct(r.bags) }}
                          />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <span className="tabular-nums">
                            <span className="text-ink-2">Estimated {fmtRange(r.estimate.bags)}, actual </span>
                            <span className="font-bold">{r.bags} bags</span>
                          </span>
                          <span className="flex items-center gap-1.5 text-sm font-semibold">
                            <verdict.Icon size={17} className="text-sea-700" aria-hidden />
                            {verdict.text}
                          </span>
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </Section>
          </>
        )}

        <Section title="What the app has learned">
          <div className="rounded-2xl border border-sand-300 bg-white p-4">
            <p className="font-display text-3xl font-extrabold">
              {pace.toFixed(2)} <span className="text-lg font-semibold text-ink-2">bags per person per hour</span>
            </p>
            <p className="mt-2 text-ink-2">
              Started as a guess of {DEFAULT_BAGS_PER_PERSON_HOUR.toFixed(2)}. Updated by {plural(db.calibration.samples, 'logged cleanup')} across all
              communities, and used in every new estimate.
            </p>
          </div>
          <p className="mt-3 text-sm text-ink-2">Early estimate, improves with every logged cleanup.</p>
        </Section>
      </div>
    </>
  )
}
