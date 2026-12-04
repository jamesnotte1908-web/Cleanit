import { useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { Button, Field, TopBar, cx, inputClass } from '../components/ui'
import { fmtRange } from '../lib/format'
import { createEvent, spotById, spotEstimate, useDb } from '../lib/store'

const pad = (n: number) => String(n).padStart(2, '0')
const toDateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** The next given weekday (0 = Sunday), never today. */
function next(weekday: number): Date {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  while (d.getDay() !== weekday) d.setDate(d.getDate() + 1)
  return d
}

const TIMES = ['07:00', '08:00', '09:00', '16:30']

export default function CreateEvent() {
  const db = useDb()
  const { id } = useParams()
  const spot = spotById(db, id)

  const tomorrow = new Date()
  tomorrow.setDate(tomorrow.getDate() + 1)
  // When tomorrow is already Saturday or Sunday, show that day once, as "Tomorrow".
  const quickDates = [
    { label: 'Tomorrow', value: toDateInput(tomorrow) },
    { label: 'Saturday', value: toDateInput(next(6)) },
    { label: 'Sunday', value: toDateInput(next(0)) },
  ].filter((q, i, all) => all.findIndex((other) => other.value === q.value) === i)

  const [date, setDate] = useState(toDateInput(next(6)))
  const [time, setTime] = useState('08:00')
  const [meetingPoint, setMeetingPoint] = useState('')
  const [withChat, setWithChat] = useState(true)
  const [createdId, setCreatedId] = useState<string>()

  // Creating the event flips the spot to "scheduled", so this check has to come first.
  if (createdId) return <Navigate to={`/e/${createdId}?new=1`} replace />
  if (!spot) return <Navigate to="/" replace />
  if (spot.status !== 'needs_cleanup') return <Navigate to={`/spot/${spot.id}`} replace />

  const estimate = spotEstimate(db, spot)
  const chip = (active: boolean) =>
    cx('min-h-12 flex-1 rounded-full border-2 px-3 font-semibold', active ? 'border-ink bg-ink text-white' : 'border-sand-300 bg-white')

  function create() {
    if (!spot || !date || !time) return
    setCreatedId(
      createEvent({
        spotId: spot.id,
        startsAt: new Date(`${date}T${time}`).toISOString(),
        meetingPoint,
        withChat,
      }),
    )
  }

  return (
    <>
      <TopBar back title="Plan a cleanup" />
      <div className="space-y-7 px-5 pt-5 pb-32">
        <div className="rounded-xl bg-sea-50 p-4">
          <p className="text-lg font-bold">{spot.name}</p>
          <p className="text-ink-2">
            Needs {fmtRange(estimate.people)} people for {fmtRange(estimate.hours)} hours
          </p>
        </div>

        <fieldset>
          <legend className="mb-2 text-xl font-bold">Which day?</legend>
          <div className="flex gap-2">
            {quickDates.map((q) => (
              <button key={q.label} type="button" aria-pressed={date === q.value} className={chip(date === q.value)} onClick={() => setDate(q.value)}>
                {q.label}
              </button>
            ))}
          </div>
          <div className="mt-3">
            <Field label="Or pick a date">
              <input type="date" className={inputClass} value={date} min={toDateInput(new Date())} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-2 text-xl font-bold">What time?</legend>
          <div className="flex gap-2">
            {TIMES.map((t) => (
              <button key={t} type="button" aria-pressed={time === t} className={chip(time === t)} onClick={() => setTime(t)}>
                {t}
              </button>
            ))}
          </div>
          <div className="mt-3">
            <Field label="Or pick a time" hint="Early morning and late afternoon are coolest.">
              <input type="time" className={inputClass} value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
        </fieldset>

        <Field label="Where do people meet?" hint="Something easy to find: a gate, a shop, a car park.">
          <input className={inputClass} value={meetingPoint} onChange={(e) => setMeetingPoint(e.target.value)} placeholder="At the pin on the map" maxLength={60} />
        </Field>

        <label className="flex min-h-14 items-center gap-3 rounded-xl border-2 border-sand-300 bg-white px-4 py-3">
          <input type="checkbox" checked={withChat} onChange={(e) => setWithChat(e.target.checked)} className="h-6 w-6 shrink-0 accent-sea-700" />
          <span>
            <span className="block font-semibold">Start a group chat for this cleanup</span>
            <span className="block text-ink-2">Everyone who joins is added.</span>
          </span>
        </label>
      </div>

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 border-t-2 border-sand-200 bg-white px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button onClick={create} disabled={!date || !time}>
          Create the cleanup
        </Button>
      </div>
    </>
  )
}
