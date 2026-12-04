import { Check, ClipboardCheck, Copy, ExternalLink, MessageCircle, MessagesSquare, PartyPopper, Share2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { BriefCard } from '../components/BriefCard'
import { MapView } from '../components/MapView'
import { Frame } from '../components/Shell'
import { Avatar, Button, Field, LinkButton, Section, Sheet, TopBar, Wordmark, inputClass } from '../components/ui'
import { fmtDate, fmtRange, fmtTime, plural } from '../lib/format'
import { canNativeShare, copyText, eventUrl, nativeShare, whatsappUrl } from '../lib/share'
import { eventById, isGoing, joinEvent, leaveEvent, person, spotById, spotEstimate, toast, useDb } from '../lib/store'

/* Visitors without a profile: remember on this device which cleanups they joined. */
const GUEST_KEY = 'tidecrew.guest'
const readGuest = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(GUEST_KEY) ?? '{}')
  } catch {
    return {}
  }
}

export default function EventPublic() {
  const db = useDb()
  const { id } = useParams()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const event = eventById(db, id)
  const spot = spotById(db, event?.spotId)
  const [asking, setAsking] = useState(false)
  const [guestName, setGuestName] = useState('')
  const [guest, setGuest] = useState(readGuest)

  if (!event || !spot) {
    return (
      <Frame>
        <div className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
          <Wordmark className="text-3xl" />
          <h1 className="mt-6 text-3xl font-extrabold">This cleanup link does not work here</h1>
          <p className="mt-3 text-lg text-ink-2">
            In this demo, cleanups are stored on the phone that created them, so the link only opens on that phone.
          </p>
          <div className="mt-8 w-full">
            <LinkButton to="/">Open TideCrew</LinkButton>
          </div>
        </div>
      </Frame>
    )
  }

  const me = db.profile
  const estimate = spot.result?.estimate ?? spotEstimate(db, spot)
  const count = event.attendees.length
  const going = me ? isGoing(event) : Boolean(guest[event.id])
  const done = spot.status === 'cleaned'
  const justCreated = params.get('new') === '1'
  const url = eventUrl(event.id)
  const shareText = `Beach cleanup at ${spot.name}, ${fmtDate(event.startsAt)} at ${fmtTime(event.startsAt)}. Can you come?`
  const missing = Math.max(0, estimate.people.low - count)
  const fill = Math.min(100, (count / estimate.people.high) * 100)
  const goal = (estimate.people.low / estimate.people.high) * 100

  function join() {
    if (me) {
      joinEvent(event!.id, me.firstName, true)
      return
    }
    setAsking(true)
  }

  function joinAsGuest() {
    const name = guestName.trim().split(/\s+/)[0]
    if (name.length < 2) return
    joinEvent(event!.id, name, false)
    const next = { ...guest, [event!.id]: name }
    try {
      localStorage.setItem(GUEST_KEY, JSON.stringify(next))
    } catch {
      // Storage blocked: the visitor is still counted for this visit.
    }
    setGuest(next)
    setAsking(false)
  }

  return (
    <Frame>
      {me ? (
        <TopBar back={`/spot/${spot.id}`} title="Beach cleanup" />
      ) : (
        <header className="flex min-h-14 items-center justify-between border-b border-sand-200 px-4">
          <Wordmark className="text-xl" />
          <Link to="/welcome" className="flex min-h-11 items-center font-semibold text-sea-700 underline underline-offset-4">
            What is this?
          </Link>
        </header>
      )}

      <div className="px-4 pt-4 pb-36">
        {justCreated && (
          <div className="rise mb-4 flex items-start gap-3 rounded-2xl bg-leaf-50 p-4">
            <PartyPopper size={26} className="mt-0.5 shrink-0 text-leaf-700" aria-hidden />
            <div>
              <p className="text-lg font-bold">Your cleanup is live.</p>
              <p>Share the link below. Anyone can join with just a first name.</p>
            </div>
          </div>
        )}

        <BriefCard spot={spot} estimate={estimate} event={event} />

        <Section title={done ? 'Who came' : 'Who is coming'}>
          {!done && (
            <div className="rounded-2xl border border-sand-300 bg-white p-4">
              <p className="font-display text-3xl font-extrabold">
                {count} <span className="text-xl font-semibold text-ink-2">of {fmtRange(estimate.people)} people</span>
              </p>
              {/* Meter: the notch marks the smallest group that can do it. */}
              <div className="relative mt-3 h-3 rounded-full bg-sea-100" role="img" aria-label={`${count} people so far, ${estimate.people.low} to ${estimate.people.high} needed`}>
                <div className="h-full rounded-full bg-sea-700" style={{ width: `${fill}%` }} />
                <span className="absolute -top-1 h-5 w-0.5 bg-ink" style={{ left: `${goal}%` }} aria-hidden />
              </div>
              <p className="mt-3">
                {missing > 0
                  ? `${plural(missing, 'more person', 'more people')} and it can go ahead.`
                  : 'Enough people to go ahead. More hands make it quicker.'}
              </p>
            </div>
          )}
          <ul className="mt-3 flex flex-wrap gap-2">
            {event.attendees.map((a, i) => {
              const who = a.memberId ? person(db, a.memberId) : { id: `guest-${i}`, firstName: a.name, verified: false, color: '#40565D' }
              return (
                <li key={`${a.name}-${i}`} className="flex items-center gap-2 rounded-full border border-sand-300 bg-white py-1 pr-3.5 pl-1">
                  <Avatar who={who} size={30} />
                  <span className="font-semibold">{a.name}</span>
                </li>
              )
            })}
          </ul>
          <p className="mt-2 text-sm text-ink-2">First names only.</p>
        </Section>

        <Section
          title="Where"
          action={
            <a
              href={`https://www.openstreetmap.org/?mlat=${spot.lat}&mlon=${spot.lng}#map=17/${spot.lat}/${spot.lng}`}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 items-center gap-1.5 font-semibold text-sea-700"
            >
              Open map <ExternalLink size={17} aria-hidden />
            </a>
          }
        >
          <MapView className="h-52 w-full overflow-hidden rounded-2xl border border-sand-300" center={spot} zoom={15} markers={[{ id: spot.id, lat: spot.lat, lng: spot.lng, status: spot.status }]} />
          <p className="mt-2">Meet at: {event.meetingPoint}</p>
        </Section>

        <Section title="What it looks like now">
          <ul className="no-scrollbar -mx-4 flex snap-x gap-2.5 overflow-x-auto px-4">
            {spot.photos.map((photo, i) => (
              <li key={photo.id} className="w-[70%] shrink-0 snap-start">
                <img src={photo.src} alt={`Photo ${i + 1} of the beach before the cleanup`} className="aspect-[4/3] w-full rounded-xl object-cover" />
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Bring a friend">
          <div className="space-y-2.5">
            {canNativeShare() && (
              <Button variant="secondary" icon={<Share2 size={22} />} onClick={() => nativeShare('Beach cleanup', shareText, url)}>
                Share
              </Button>
            )}
            <a
              href={whatsappUrl(shareText, url)}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border-2 border-ink bg-white px-5 text-lg font-semibold active:bg-sand-100"
            >
              <MessageCircle size={22} aria-hidden />
              Send on WhatsApp
            </a>
            <Button
              variant="secondary"
              icon={<Copy size={22} />}
              onClick={async () => toast((await copyText(url)) ? 'Link copied.' : 'Could not copy. Press and hold the link instead.')}
            >
              Copy link
            </Button>
            <p className="rounded-lg bg-sand-100 px-3 py-2 text-sm break-all text-ink-2">{url}</p>
          </div>
        </Section>

        {me && (going || event.organizerId === 'me') && (
          <Section title="For the crew">
            <div className="space-y-2.5">
              {event.chatId && (
                <LinkButton to={`/chat/${event.chatId}`} variant="secondary" icon={<MessagesSquare size={22} />}>
                  Open the group chat
                </LinkButton>
              )}
              {!done && (
                <LinkButton to={`/spot/${spot.id}/log`} variant="secondary" icon={<ClipboardCheck size={22} />}>
                  Cleanup done? Log the results
                </LinkButton>
              )}
            </div>
          </Section>
        )}

        {!me && (
          <p className="mt-8 text-center text-ink-2">
            Want to organise your own?{' '}
            <Link to="/welcome" className="font-semibold text-sea-700 underline underline-offset-4">
              Join TideCrew
            </Link>
          </p>
        )}
      </div>

      <div className="fixed bottom-0 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 border-t-2 border-sand-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {done ? (
          <Button onClick={() => navigate(me ? `/spot/${spot.id}` : '/welcome')}>{me ? 'See the results' : 'This cleanup is done. Join TideCrew'}</Button>
        ) : going ? (
          <div className="flex items-center gap-3">
            <p className="flex flex-1 items-center gap-2 text-lg font-bold text-leaf-700">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-leaf-600 text-white">
                <Check size={22} strokeWidth={3} aria-hidden />
              </span>
              You are in. See you {fmtDate(event.startsAt).split(' ')[0]}.
            </p>
            {me && event.organizerId !== 'me' && (
              <Button small variant="quiet" onClick={() => leaveEvent(event.id)}>
                Can’t come
              </Button>
            )}
          </div>
        ) : (
          <Button onClick={join}>I’m in</Button>
        )}
      </div>

      {asking && (
        <Sheet title="Great. What is your first name?" onClose={() => setAsking(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              joinAsGuest()
            }}
          >
            <Field label="First name" hint="Only your first name is shown on this page.">
              <input className={inputClass} value={guestName} onChange={(e) => setGuestName(e.target.value)} autoComplete="given-name" autoCapitalize="words" maxLength={24} autoFocus />
            </Field>
            <div className="mt-5">
              <Button type="submit" disabled={guestName.trim().length < 2}>
                Count me in
              </Button>
            </div>
          </form>
        </Sheet>
      )}
    </Frame>
  )
}
