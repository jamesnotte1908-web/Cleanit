import { Camera, Check, ChevronLeft, ImagePlus, LocateFixed, UserRoundX, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MapView } from '../components/MapView'
import { Button, Field, StepDots, Stepper, cx, inputClass } from '../components/ui'
import { distanceKm, getDeviceLocation, type LatLng } from '../lib/geo'
import { fileToDataUrl, samplePhoto } from '../lib/images'
import { myCity, reportSpot, setLocation, toast, uid, useDb } from '../lib/store'
import type { Photo } from '../lib/types'

const MIN_PHOTOS = 3
const MAX_PHOTOS = 5
const LENGTHS = [50, 100, 200, 500]
const SAMPLE_SET = ['j-heavy-1', 'j-medium-1', 'j-heavy-2', 'j-medium-2']

type Step = 1 | 2 | 3 | 'analysing'

export default function Report() {
  const db = useDb()
  const navigate = useNavigate()
  const city = myCity(db)
  const fileInput = useRef<HTMLInputElement>(null)

  const nearby = db.location && distanceKm(db.location, city) < 100 ? db.location : null
  const [step, setStep] = useState<Step>(1)
  const [pin, setPin] = useState<LatLng | null>(nearby)
  // The view only moves when "Use my location" is pressed, never on a tap, so the pin stays in sight.
  const [view, setView] = useState<{ center: LatLng; zoom: number }>({ center: nearby ?? city, zoom: nearby ? 16 : city.zoom })
  const [lengthM, setLengthM] = useState(100)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [done, setDone] = useState(0)
  const [locating, setLocating] = useState(false)

  async function findMe() {
    setLocating(true)
    const pos = await getDeviceLocation()
    setLocating(false)
    if (!pos) return toast('Could not get your location. Tap the map instead.')
    setLocation(pos)
    setPin(pos)
    setView({ center: pos, zoom: 16 })
  }

  async function addFiles(files: FileList | null) {
    if (!files) return
    const room = MAX_PHOTOS - photos.length
    const picked = [...files].slice(0, room)
    if (files.length > room) toast(`Up to ${MAX_PHOTOS} photos. The rest were left out.`)
    const added: Photo[] = []
    for (const file of picked) {
      try {
        added.push({
          id: uid(),
          src: await fileToDataUrl(file),
          // The file's own date is the closest thing we have to when it was taken.
          takenAt: new Date(file.lastModified || Date.now()).toISOString(),
        })
      } catch {
        toast('One photo could not be read.')
      }
    }
    setPhotos((current) => [...current, ...added])
    if (fileInput.current) fileInput.current.value = ''
  }

  function fillSamples() {
    const now = Date.now()
    setPhotos(SAMPLE_SET.map((sample, i) => ({ id: uid(), src: samplePhoto(sample), takenAt: new Date(now - (12 - i * 2) * 60000).toISOString() })))
  }

  async function submit() {
    if (!pin) return
    setStep('analysing')
    setDone(0)
    const id = await reportSpot({ name, note, lat: pin.lat, lng: pin.lng, lengthM, photos }, setDone)
    navigate(`/spot/${id}`, { replace: true })
  }

  if (step === 'analysing') {
    const current = Math.min(done + 1, photos.length)
    return (
      <div className="flex min-h-dvh flex-col px-5 pt-14 pb-8">
        <h1 className="text-[2rem] font-extrabold">Looking at your photos</h1>
        <p className="mt-2 text-lg text-ink-2" role="status">
          {done < photos.length ? `Photo ${current} of ${photos.length}` : 'Working out the plan'}
        </p>
        <ul className="mt-6 grid grid-cols-2 gap-3">
          {photos.map((photo, i) => (
            <li key={photo.id} className="relative overflow-hidden rounded-xl bg-sand-200">
              <img src={photo.src} alt="" className={cx('aspect-[4/3] w-full object-cover', i > done && 'opacity-50')} />
              {i === done && <span className="scan absolute inset-x-0 top-0 h-1/4 bg-gradient-to-b from-transparent to-white/70" aria-hidden />}
              {i < done && (
                <span className="absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-full bg-leaf-600 text-white">
                  <Check size={20} strokeWidth={3} aria-label="Done" />
                </span>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-6 text-ink-2">Counting only the litter that is visible. Nothing buried or out of frame.</p>
      </div>
    )
  }

  const canContinue = step === 1 ? pin !== null : step === 2 ? photos.length >= MIN_PHOTOS : name.trim().length >= 2

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex min-h-14 items-center gap-2 px-2">
        <button
          type="button"
          aria-label="Back"
          onClick={() => (step === 1 ? navigate(-1) : setStep((step - 1) as Step))}
          className="flex h-12 w-12 items-center justify-center rounded-full active:bg-sand-200"
        >
          <ChevronLeft size={28} />
        </button>
        <StepDots step={step} total={3} />
      </div>

      {step === 1 && (
        <div className="flex flex-1 flex-col">
          <div className="px-5">
            <h1 className="mt-2 text-[2rem] font-extrabold">Where is the litter?</h1>
            <p className="mt-1 text-lg text-ink-2">{pin ? 'Drag the pin or tap to move it.' : 'Tap the map to drop a pin.'}</p>
          </div>
          <div className="relative mt-4">
            <MapView className="h-[38dvh] min-h-56 w-full" center={view.center} zoom={view.zoom} pick={pin} onPick={setPin} />
            <button
              type="button"
              onClick={findMe}
              disabled={locating}
              className="absolute top-3 left-3 flex min-h-12 items-center gap-2 rounded-full border-2 border-ink bg-white px-4 font-semibold active:bg-sand-100"
            >
              <LocateFixed size={20} aria-hidden />
              {locating ? 'Finding you…' : 'Use my location'}
            </button>
          </div>
          <div className="px-5 pt-5">
            <h2 className="text-xl font-bold">How long is the littered stretch?</h2>
            <div className="mt-4">
              <Stepper label="length in metres" value={lengthM} step={10} min={10} max={2000} unit="m" onChange={setLengthM} />
            </div>
            <div className="mt-4 flex gap-2">
              {LENGTHS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setLengthM(m)}
                  className={cx(
                    'min-h-11 flex-1 rounded-full border-2 font-semibold',
                    lengthM === m ? 'border-ink bg-ink text-white' : 'border-sand-300 bg-white',
                  )}
                >
                  {m} m
                </button>
              ))}
            </div>
            <p className="mt-3 text-ink-2">A rough guess is fine. 100 m is about a football pitch.</p>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="flex-1 px-5">
          <h1 className="mt-2 text-[2rem] font-extrabold">Add 3 to 5 photos</h1>
          <p className="mt-1 text-lg text-ink-2">Walk along the stretch and take one every few steps.</p>

          <ul className="mt-5 grid grid-cols-3 gap-2.5">
            {photos.map((photo, i) => (
              <li key={photo.id} className="relative">
                <img src={photo.src} alt={`Photo ${i + 1}`} className="aspect-square w-full rounded-xl object-cover" />
                <button
                  type="button"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => setPhotos(photos.filter((p) => p.id !== photo.id))}
                  className="absolute -top-2 -right-2 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-ink text-white"
                >
                  <X size={18} strokeWidth={3} />
                </button>
              </li>
            ))}
            {photos.length < MAX_PHOTOS && (
              <li>
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-sea-700 bg-sea-50 font-semibold text-sea-800 active:bg-sea-100"
                >
                  <ImagePlus size={30} aria-hidden />
                  Add
                </button>
              </li>
            )}
          </ul>
          <input ref={fileInput} type="file" accept="image/*" multiple className="hidden" onChange={(e) => addFiles(e.target.files)} />

          <p className="mt-3 font-semibold" aria-live="polite">
            {photos.length} of {MIN_PHOTOS} to {MAX_PHOTOS} photos
          </p>

          <ul className="mt-5 space-y-3 rounded-xl bg-sand-100 p-4">
            <li className="flex items-start gap-3">
              <Camera size={22} className="mt-0.5 shrink-0 text-sea-700" aria-hidden />
              Stand close enough that you can see the litter clearly.
            </li>
            <li className="flex items-start gap-3">
              <UserRoundX size={22} className="mt-0.5 shrink-0 text-sea-700" aria-hidden />
              Please keep people’s faces out of the photos.
            </li>
          </ul>

          {photos.length === 0 && (
            <button type="button" onClick={fillSamples} className="mt-4 min-h-11 font-semibold text-sea-700 underline underline-offset-4">
              No photos to hand? Use sample photos
            </button>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="flex-1 space-y-5 px-5">
          <div>
            <h1 className="mt-2 text-[2rem] font-extrabold">Last thing: name the spot</h1>
            <p className="mt-1 text-lg text-ink-2">So neighbours know which beach you mean.</p>
          </div>
          <Field label="Name of the spot">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Beach behind the school" maxLength={40} autoFocus />
          </Field>
          <Field label="Anything people should know? (optional)">
            <textarea
              className={cx(inputClass, 'min-h-28 py-3')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Where to park, what the worst part is…"
              maxLength={160}
            />
          </Field>
        </div>
      )}

      <div className="sticky bottom-0 mt-6 border-t-2 border-sand-200 bg-white px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {step === 3 ? (
          <Button onClick={submit} disabled={!canContinue}>
            Get the cleanup plan
          </Button>
        ) : (
          <Button onClick={() => setStep((step + 1) as Step)} disabled={!canContinue}>
            Continue
          </Button>
        )}
      </div>
    </div>
  )
}
