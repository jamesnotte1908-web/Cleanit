import { Camera, ClipboardList, Users } from 'lucide-react'
import { Navigate } from 'react-router-dom'
import { Frame } from '../components/Shell'
import { LinkButton, Wordmark } from '../components/ui'
import { samplePhoto } from '../lib/images'
import { useDb } from '../lib/store'

const STEPS = [
  { Icon: Camera, text: 'Photograph a littered beach' },
  { Icon: ClipboardList, text: 'Get a plan: people, time, bags' },
  { Icon: Users, text: 'Meet neighbours and clean it up' },
]

export default function Welcome() {
  const db = useDb()
  if (db.profile) return <Navigate to="/" replace />

  return (
    <Frame>
      <div className="flex min-h-dvh flex-col">
        <div className="relative h-[38dvh] min-h-52 bg-sea-700">
          <img src={samplePhoto('e-clean')} alt="" className="h-full w-full object-cover" />
          {/* Sand-coloured wave that the photo sits behind */}
          <svg viewBox="0 0 480 40" preserveAspectRatio="none" className="absolute inset-x-0 -bottom-px h-8 w-full text-sand-50" aria-hidden>
            <path d="M0 22 C 60 2, 110 2, 170 18 S 290 38, 350 20 S 440 4, 480 16 V40 H0 Z" fill="currentColor" />
          </svg>
        </div>

        <div className="flex flex-1 flex-col px-6 pt-3 pb-8">
          <Wordmark className="text-3xl" />
          <h1 className="mt-3 text-[2.5rem] leading-[1.02] font-extrabold">Cleaner beaches, together.</h1>

          <ol className="mt-6 space-y-3">
            {STEPS.map(({ Icon, text }, i) => (
              <li key={text} className="flex items-center gap-3.5 text-lg">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sea-100 text-sea-800">
                  <Icon size={22} aria-hidden />
                </span>
                <span>
                  <span className="sr-only">Step {i + 1}: </span>
                  {text}
                </span>
              </li>
            ))}
          </ol>

          <div className="mt-auto pt-8">
            <LinkButton to="/join">Get started</LinkButton>
            <p className="mt-3 text-center text-ink-2">Takes about a minute. Free.</p>
          </div>
        </div>
      </div>
    </Frame>
  )
}
