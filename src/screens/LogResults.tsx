import { ImagePlus } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { Button, Stepper, TopBar } from '../components/ui'
import { fmtRange } from '../lib/format'
import { fileToDataUrl, samplePhoto } from '../lib/images'
import { eventById, logResult, spotById, spotEstimate, toast, uid, useDb } from '../lib/store'
import type { Photo } from '../lib/types'

function Block({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-sand-300 bg-white p-4">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-bold">{title}</h2>
        {hint && <span className="text-ink-2">{hint}</span>}
      </div>
      {children}
    </section>
  )
}

export default function LogResults() {
  const db = useDb()
  const { id } = useParams()
  const navigate = useNavigate()
  const spot = spotById(db, id)
  const event = eventById(db, spot?.eventId)
  const fileInput = useRef<HTMLInputElement>(null)

  const estimate = spot ? spotEstimate(db, spot) : null
  // Start from numbers that hang together; the organiser corrects them to what really happened.
  const [people, setPeople] = useState(Math.max(event?.attendees.length ?? 0, estimate?.people.low ?? 2))
  const [hours, setHours] = useState(estimate ? Math.round(estimate.hours.low + estimate.hours.high) / 2 : 2)
  const [bags, setBags] = useState(estimate ? Math.round((estimate.bags.low + estimate.bags.high) / 2) : 10)
  const [weighed, setWeighed] = useState(false)
  const [weightKg, setWeightKg] = useState(50)
  const [after, setAfter] = useState<Photo>()

  if (!spot || !estimate) return <Navigate to="/" replace />
  if (spot.status === 'cleaned') return <Navigate to={`/spot/${spot.id}`} replace />

  async function pick(files: FileList | null) {
    if (!files?.[0]) return
    try {
      setAfter({ id: uid(), src: await fileToDataUrl(files[0]), takenAt: new Date(files[0].lastModified || Date.now()).toISOString() })
    } catch {
      toast('Could not read that photo.')
    }
  }

  /** Demo aid: the "clean" picture that belongs to the same sample scene, if this spot uses sample photos. */
  function sampleAfter() {
    const scene = spot!.photos[0]?.src.match(/photos\/([a-j])-/)?.[1] ?? 'j'
    setAfter({ id: uid(), src: samplePhoto(`${scene}-clean`), takenAt: new Date().toISOString() })
  }

  function save() {
    logResult({ spotId: spot!.id, people, hours, bags, weightKg: weighed ? weightKg : undefined, afterPhoto: after })
    toast('Logged. Thank you.')
    navigate(`/spot/${spot!.id}`, { replace: true })
  }

  return (
    <>
      <TopBar back title="Log the results" />
      <div className="space-y-4 px-4 pt-4 pb-32">
        <p className="text-lg text-ink-2">{spot.name}. Rough numbers are fine.</p>

        <Block title="People who came" hint={`est. ${fmtRange(estimate.people)}`}>
          <Stepper label="people" value={people} min={1} max={500} onChange={setPeople} />
        </Block>
        <Block title="Hours on the beach" hint={`est. ${fmtRange(estimate.hours)}`}>
          <Stepper label="hours" value={hours} step={0.5} min={0.5} max={12} onChange={setHours} />
        </Block>
        <Block title="Bags filled" hint={`est. ${fmtRange(estimate.bags)}`}>
          <Stepper label="bags" value={bags} min={1} max={2000} onChange={setBags} />
        </Block>

        <Block title="Weight" hint="optional">
          {weighed ? (
            <Stepper label="weight in kilograms" value={weightKg} step={5} min={5} max={10000} unit="kg" onChange={setWeightKg} />
          ) : (
            <Button variant="quiet" small onClick={() => setWeighed(true)}>
              We weighed it
            </Button>
          )}
        </Block>

        <Block title="After photo" hint="optional">
          {after ? (
            <div>
              <img src={after.src} alt="The beach after the cleanup" className="aspect-[4/3] w-full rounded-xl object-cover" />
              <Button variant="quiet" small className="mt-3" onClick={() => setAfter(undefined)}>
                Remove
              </Button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="flex min-h-28 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-sea-700 bg-sea-50 font-semibold text-sea-800 active:bg-sea-100"
              >
                <ImagePlus size={30} aria-hidden />
                Add the after photo
              </button>
              <p className="mt-2 text-ink-2">Same place as a before photo works best. No faces, please.</p>
              <button type="button" onClick={sampleAfter} className="mt-1 min-h-11 font-semibold text-sea-700 underline underline-offset-4">
                Use a sample photo
              </button>
            </>
          )}
          <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files)} />
        </Block>
      </div>

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 border-t-2 border-sand-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button onClick={save}>Save the results</Button>
      </div>
    </>
  )
}
