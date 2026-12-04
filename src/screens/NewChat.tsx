import { Check } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Button, Field, TopBar, VerifiedTick, cx, inputClass } from '../components/ui'
import { plural } from '../lib/format'
import { createChat, myCity, useDb } from '../lib/store'

const IDEAS = ['Sunday morning crew', 'Dog walkers', 'School run pickers']

export default function NewChat() {
  const db = useDb()
  const navigate = useNavigate()
  const city = myCity(db)
  const members = db.members.filter((m) => m.cityId === city.id)
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])

  const toggle = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]))
  const ready = name.trim().length >= 3 && picked.length >= 1

  return (
    <>
      <TopBar back title="New group chat" />
      <div className="px-5 pt-5 pb-32">
        <Field label="Name of the group">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="Sunday morning crew" maxLength={32} autoFocus />
        </Field>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {IDEAS.map((idea) => (
            <button key={idea} type="button" onClick={() => setName(idea)} className="min-h-10 rounded-full bg-sand-100 px-3.5 font-semibold active:bg-sand-200">
              {idea}
            </button>
          ))}
        </div>

        <h2 className="mt-7 text-xl font-bold">Who is in it?</h2>
        <p className="text-ink-2">Members of {city.name}. They can leave at any time.</p>
        <ul className="mt-3 space-y-2">
          {members.map((m) => {
            const on = picked.includes(m.id)
            return (
              <li key={m.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggle(m.id)}
                  className={cx(
                    'flex min-h-16 w-full items-center gap-3 rounded-xl border-2 px-3 py-2 text-left',
                    on ? 'border-sea-700 bg-sea-50' : 'border-sand-300 bg-white',
                  )}
                >
                  <Avatar who={m} size={44} />
                  <span className="flex flex-1 items-center gap-1.5 text-lg font-semibold">
                    {m.firstName}
                    {m.verified && <VerifiedTick />}
                  </span>
                  <span className={cx('flex h-7 w-7 items-center justify-center rounded-md border-2', on ? 'border-sea-700 bg-sea-700 text-white' : 'border-sand-400 bg-white')}>
                    {on && <Check size={18} strokeWidth={3} aria-hidden />}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 border-t-2 border-sand-200 bg-white px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button disabled={!ready} onClick={() => navigate(`/chat/${createChat(name, picked)}`, { replace: true })}>
          {picked.length ? `Create group with ${plural(picked.length, 'person', 'people')}` : 'Create group'}
        </Button>
      </div>
    </>
  )
}
