import { Camera, Check, ChevronLeft, LocateFixed, MessageSquareText, Plus } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Frame } from '../components/Shell'
import { Avatar, Button, Field, StepDots, VerifiedTick, cx, inputClass } from '../components/ui'
import { fmtDistance, plural } from '../lib/format'
import { distanceKm, getDeviceLocation, type LatLng } from '../lib/geo'
import { fileToDataUrl } from '../lib/images'
import { FALLBACK_CITY_ID } from '../lib/seed'
import { createProfile, memberCount, toast, useDb } from '../lib/store'

type Step = 'name' | 'community' | 'phone' | 'code' | 'done'

/** Beyond this, the nearest listed group is not really "near you". */
const NEARBY_KM = 150

const newCode = () => String(Math.floor(100000 + Math.random() * 900000))
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`

export default function Onboarding() {
  const db = useDb()
  const navigate = useNavigate()
  const fileInput = useRef<HTMLInputElement>(null)

  const [step, setStep] = useState<Step>('name')
  const [firstName, setFirstName] = useState('')
  const [photo, setPhoto] = useState<string>()
  const [cityId, setCityId] = useState(FALLBACK_CITY_ID)
  const [location, setLocation] = useState<LatLng | null>(null)
  const [locating, setLocating] = useState(false)
  const [newCityName, setNewCityName] = useState<string | null>(null)
  const [phone, setPhone] = useState('')
  const [sentCode, setSentCode] = useState('')
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState(false)

  const cities = useMemo(() => {
    const list = db.cities.map((city) => ({
      city,
      km: location ? distanceKm(location, city) : null,
      spots: db.spots.filter((s) => s.cityId === city.id).length,
    }))
    if (location) list.sort((a, b) => (a.km ?? 0) - (b.km ?? 0))
    return list
  }, [db.cities, db.spots, location])

  // Already set up: nothing to do here (the last step navigates away itself).
  if (db.profile && step !== 'done') return <Navigate to="/" replace />

  const farFromAll = location !== null && cities.every((c) => (c.km ?? 0) > NEARBY_KM)
  const stepNumber = step === 'name' ? 1 : step === 'community' ? 2 : 3
  const cityName = newCityName?.trim() || db.cities.find((c) => c.id === cityId)?.name || ''

  async function findMe() {
    setLocating(true)
    const pos = await getDeviceLocation()
    setLocating(false)
    if (!pos) {
      toast('Could not get your location. Pick a place from the list.')
      return
    }
    setLocation(pos)
    const nearest = db.cities
      .map((city) => ({ city, km: distanceKm(pos, city) }))
      .sort((a, b) => a.km - b.km)[0]
    if (nearest.km <= NEARBY_KM) {
      setCityId(nearest.city.id)
      setNewCityName(null)
    } else {
      setNewCityName('')
    }
  }

  async function pickPhoto(files: FileList | null) {
    if (!files?.[0]) return
    try {
      setPhoto(await fileToDataUrl(files[0], 320, 0.8))
    } catch {
      toast('Could not read that photo.')
    }
  }

  function sendCode() {
    setSentCode(newCode())
    setCode('')
    setCodeError(false)
    setStep('code')
  }

  function verify() {
    if (code.replace(/\D/g, '') !== sentCode) {
      setCodeError(true)
      return
    }
    createProfile({
      firstName,
      photo,
      cityId,
      newCity: newCityName?.trim() && location ? { name: newCityName.trim(), ...location } : undefined,
      location: location ?? undefined,
      phone,
      verified: true,
    })
    setStep('done')
  }

  const back: Partial<Record<Step, () => void>> = {
    name: () => navigate('/welcome'),
    community: () => setStep('name'),
    phone: () => setStep('community'),
    code: () => setStep('phone'),
  }

  if (step === 'done') {
    const me = db.profile
    const city = db.cities.find((c) => c.id === me?.cityId)
    return (
      <Frame>
        <div className="flex min-h-dvh flex-col px-6 pt-16 pb-8 text-center">
          <div className="rise mx-auto">{me && <Avatar who={me} size={112} tick />}</div>
          <h1 className="mt-6 text-4xl font-extrabold">You are in, {me?.firstName}.</h1>
          <p className="mt-3 flex items-center justify-center gap-1.5 text-lg">
            <VerifiedTick size={22} /> Verified member
          </p>
          {city && (
            <p className="mt-1 text-lg text-ink-2">
              {city.name} group, {plural(memberCount(db, city) - 1, 'neighbour')}
            </p>
          )}
          <div className="mt-auto">
            <Button onClick={() => navigate('/', { replace: true })}>See beaches near you</Button>
          </div>
        </div>
      </Frame>
    )
  }

  return (
    <Frame>
      {/* Mock text message. No real SMS is sent in this demo. */}
      {step === 'code' && (
        <div className="fixed top-3 left-1/2 z-40 w-full max-w-[480px] -translate-x-1/2 px-3">
          <button
            type="button"
            onClick={() => {
              setCode(sentCode)
              setCodeError(false)
            }}
            className="rise flex w-full items-center gap-3 rounded-2xl bg-ink p-3.5 text-left text-white shadow-lg"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-leaf-600">
              <MessageSquareText size={22} aria-hidden />
            </span>
            <span className="flex-1">
              <span className="block text-sm opacity-80">Messages, now</span>
              <span className="block font-semibold">TideCrew: your code is {spaced(sentCode)}</span>
            </span>
            <span className="rounded-lg bg-white/15 px-2.5 py-1.5 text-sm font-semibold">Tap to fill</span>
          </button>
        </div>
      )}

      <div className="flex min-h-dvh flex-col px-5 pb-8">
        <div className="flex min-h-14 items-center gap-2">
          <button
            type="button"
            aria-label="Back"
            onClick={back[step]}
            className="-ml-3 flex h-12 w-12 items-center justify-center rounded-full active:bg-sand-200"
          >
            <ChevronLeft size={28} />
          </button>
          <StepDots step={stepNumber} total={3} />
        </div>

        {step === 'name' && (
          <form
            className="flex flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault()
              if (firstName.trim().length >= 2) setStep('community')
            }}
          >
            <h1 className="mt-4 text-[2rem] font-extrabold">What is your first name?</h1>
            <p className="mt-2 text-lg text-ink-2">Only your first name is shown to others.</p>
            <div className="mt-6">
              <Field label="First name">
                <input
                  className={inputClass}
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  autoComplete="given-name"
                  autoCapitalize="words"
                  maxLength={24}
                  autoFocus
                />
              </Field>
            </div>

            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="mt-5 flex items-center gap-4 rounded-xl border-2 border-dashed border-sand-300 p-3 text-left active:bg-sand-100"
            >
              {photo ? (
                <img src={photo} alt="" className="h-16 w-16 rounded-full object-cover" />
              ) : (
                <span className="flex h-16 w-16 items-center justify-center rounded-full bg-sand-200 text-ink-2">
                  <Camera size={26} aria-hidden />
                </span>
              )}
              <span>
                <span className="block font-semibold">{photo ? 'Change photo' : 'Add a photo'}</span>
                <span className="block text-ink-2">Optional. Helps people find you on the beach.</span>
              </span>
            </button>
            <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={(e) => pickPhoto(e.target.files)} />

            <div className="mt-auto pt-8">
              <Button type="submit" disabled={firstName.trim().length < 2}>
                Continue
              </Button>
            </div>
          </form>
        )}

        {step === 'community' && (
          <div className="flex flex-1 flex-col">
            <h1 className="mt-4 text-[2rem] font-extrabold">Where will you help?</h1>
            <p className="mt-2 text-lg text-ink-2">Pick your local group. You can change it later.</p>

            <Button variant="secondary" className="mt-5" icon={<LocateFixed size={22} />} onClick={findMe} disabled={locating}>
              {locating ? 'Finding you…' : location ? 'Location found' : 'Use my location'}
            </Button>

            {farFromAll && (
              <div className="mt-4 rounded-xl border-2 border-sea-700 bg-sea-50 p-4">
                <p className="font-bold">No group near you yet.</p>
                <p className="mt-0.5 text-ink-2">Start one for your area, or join another below.</p>
                <div className="mt-3">
                  <Field label="Name of your area">
                    <input
                      className={inputClass}
                      placeholder="Town or beach name"
                      value={newCityName ?? ''}
                      onChange={(e) => setNewCityName(e.target.value)}
                      maxLength={30}
                    />
                  </Field>
                </div>
              </div>
            )}

            <ul className="mt-4 space-y-2.5" role="radiogroup" aria-label="Local group">
              {cities.map(({ city, km, spots }) => {
                const selected = !newCityName?.trim() && city.id === cityId
                return (
                  <li key={city.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setCityId(city.id)
                        if (newCityName !== null) setNewCityName(farFromAll ? '' : null)
                      }}
                      className={cx(
                        'flex min-h-[4.5rem] w-full items-center gap-3 rounded-xl border-2 px-4 py-2.5 text-left',
                        selected ? 'border-sea-700 bg-sea-50' : 'border-sand-300 bg-white',
                      )}
                    >
                      <span
                        className={cx(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2',
                          selected ? 'border-sea-700 bg-sea-700 text-white' : 'border-sand-400',
                        )}
                      >
                        {selected && <Check size={18} strokeWidth={3} aria-hidden />}
                      </span>
                      <span className="flex-1">
                        <span className="block text-lg font-bold">{city.name}</span>
                        <span className="block text-ink-2">
                          {plural(memberCount(db, city), 'member')}, {spots ? plural(spots, 'spot') : 'no spots yet'}
                        </span>
                      </span>
                      {km !== null && <span className="text-ink-2">{fmtDistance(km)}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>

            {!location && (
              <p className="mt-4 flex items-start gap-2 text-ink-2">
                <Plus size={20} className="mt-0.5 shrink-0" aria-hidden />
                Not on the list? Tap “Use my location” and you can start a group for your area.
              </p>
            )}

            <div className="sticky bottom-0 -mx-5 mt-auto bg-sand-50 px-5 pt-6 pb-2">
              <Button onClick={() => setStep('phone')}>Join {cityName || 'this group'}</Button>
            </div>
          </div>
        )}

        {step === 'phone' && (
          <form
            className="flex flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault()
              if (phone.replace(/\D/g, '').length >= 8) sendCode()
            }}
          >
            <h1 className="mt-4 text-[2rem] font-extrabold">Confirm it is really you</h1>
            <p className="mt-2 text-lg text-ink-2">
              We text you a 6-digit code. Verified members get a tick <VerifiedTick /> so everyone knows who is coming.
            </p>
            <div className="mt-6">
              <Field label="Mobile number" hint="Never shown to other members.">
                <input
                  className={inputClass}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+66 81 234 5678"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  autoFocus
                />
              </Field>
            </div>
            <div className="mt-auto pt-8">
              <Button type="submit" disabled={phone.replace(/\D/g, '').length < 8}>
                Text me a code
              </Button>
              <p className="mt-3 text-center text-sm text-ink-2">Demo: no real text message is sent.</p>
            </div>
          </form>
        )}

        {step === 'code' && (
          <form
            className="flex flex-1 flex-col"
            onSubmit={(e) => {
              e.preventDefault()
              verify()
            }}
          >
            <h1 className="mt-16 text-[2rem] font-extrabold">Enter the 6-digit code</h1>
            <p className="mt-2 text-lg text-ink-2">Sent to {phone}.</p>
            <div className="mt-6">
              <Field label="Code">
                <input
                  className={cx(inputClass, 'text-center font-display text-3xl font-bold tracking-[0.3em]', codeError && 'border-coral-600')}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={7}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/[^\d ]/g, ''))
                    setCodeError(false)
                  }}
                  aria-invalid={codeError}
                />
              </Field>
              {codeError && <p className="mt-2 font-semibold text-coral-700">That code does not match. Check the message and try again.</p>}
            </div>
            <button type="button" onClick={sendCode} className="mt-4 min-h-11 self-start font-semibold text-sea-700 underline underline-offset-4">
              Send a new code
            </button>
            <div className="mt-auto pt-8">
              <Button type="submit" disabled={code.replace(/\D/g, '').length < 6}>
                Verify
              </Button>
            </div>
          </form>
        )}
      </div>
    </Frame>
  )
}
