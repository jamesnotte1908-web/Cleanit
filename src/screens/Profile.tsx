import { Camera, RotateCcw } from 'lucide-react'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Button, Field, Section, Sheet, TopBar, VerifiedTick, inputClass } from '../components/ui'
import { timeAgo } from '../lib/format'
import { fileToDataUrl } from '../lib/images'
import { isGoing, myCity, resetDemo, toast, updateProfile, useDb } from '../lib/store'

const MOCKED = [
  'Photo analysis is a stand-in. No AI looks at the photos yet.',
  'The verification code is shown on screen. No text message is sent.',
  'Members, chats and the first spots are sample data.',
  'Everything is saved on this phone only, so cleanup links open only here.',
  'The sample pictures are illustrations, not real photos.',
]

export default function Profile() {
  const db = useDb()
  const navigate = useNavigate()
  const me = db.profile
  const city = myCity(db)
  const fileInput = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(me?.firstName ?? '')

  if (!me) return null

  const reported = db.spots.filter((s) => s.reportedBy === 'me').length
  const joined = db.events.filter(isGoing).length

  async function pickPhoto(files: FileList | null) {
    if (!files?.[0]) return
    try {
      updateProfile({ photo: await fileToDataUrl(files[0], 320, 0.8) })
    } catch {
      toast('Could not read that photo.')
    }
  }

  return (
    <>
      <TopBar back="/" title="Your profile" />
      <div className="px-4 pt-6">
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => fileInput.current?.click()} className="relative rounded-full" aria-label="Change your photo">
            <Avatar who={me} size={92} />
            <span className="absolute -right-1 -bottom-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-sand-50 bg-ink text-white">
              <Camera size={18} aria-hidden />
            </span>
          </button>
          <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={(e) => pickPhoto(e.target.files)} />
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-3xl font-extrabold">
              <span className="truncate">{me.firstName}</span>
              {me.verified && <VerifiedTick size={26} />}
            </h2>
            <p className="text-lg text-ink-2">{city.name}</p>
            <p className="text-ink-2">
              {me.verified ? 'Verified member' : 'Not verified yet'}, joined {timeAgo(me.joinedAt)}
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-sand-300 bg-white p-4">
            <div className="font-display text-3xl font-extrabold">{reported}</div>
            <div className="text-ink-2">{reported === 1 ? 'spot reported' : 'spots reported'}</div>
          </div>
          <div className="rounded-2xl border border-sand-300 bg-white p-4">
            <div className="font-display text-3xl font-extrabold">{joined}</div>
            <div className="text-ink-2">{joined === 1 ? 'cleanup joined' : 'cleanups joined'}</div>
          </div>
        </div>

        <div className="mt-4">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Change my name
          </Button>
        </div>

        <Section title="About this demo">
          <ul className="space-y-2 rounded-2xl bg-sand-100 p-4">
            {MOCKED.map((line) => (
              <li key={line} className="flex gap-2.5">
                <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-2" aria-hidden />
                {line}
              </li>
            ))}
          </ul>
          <div className="mt-4 space-y-3">
            <Button
              variant="secondary"
              icon={<RotateCcw size={20} />}
              onClick={() => {
                resetDemo(false)
                toast('Sample data restored.')
              }}
            >
              Reset the sample data
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                resetDemo(true)
                navigate('/welcome')
              }}
            >
              Start over from the welcome screen
            </Button>
          </div>
        </Section>
      </div>

      {editing && (
        <Sheet title="Your first name" onClose={() => setEditing(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim().length < 2) return
              updateProfile({ firstName: name.trim() })
              setEditing(false)
            }}
          >
            <Field label="First name" hint="Only your first name is shown to others.">
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus />
            </Field>
            <div className="mt-5">
              <Button type="submit" disabled={name.trim().length < 2}>
                Save
              </Button>
            </div>
          </form>
        </Sheet>
      )}
    </>
  )
}
