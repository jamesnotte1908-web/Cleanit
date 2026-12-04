import { CalendarDays, ChevronRight, Send } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Avatar, Button, TopBar, VerifiedTick, cx } from '../components/ui'
import { fmtChatTime, fmtDate, fmtTime, plural } from '../lib/format'
import { eventById, isInChat, joinChat, markRead, person, sendMessage, spotById, useDb } from '../lib/store'

export default function Chat() {
  const db = useDb()
  const { id } = useParams()
  const chat = db.chats.find((c) => c.id === id)
  const [text, setText] = useState('')
  const messages = db.messages.filter((m) => m.chatId === id)
  const count = messages.length

  useEffect(() => {
    if (id) markRead(id)
    // Newest message in view, clear of the message box.
    window.scrollTo(0, document.documentElement.scrollHeight)
  }, [id, count])

  if (!chat) return <Navigate to="/community" replace />

  const joined = isInChat(db, chat)
  const event = eventById(db, chat.eventId)
  const spot = spotById(db, event?.spotId)
  const size = chat.kind === 'everyone' ? db.members.filter((m) => m.cityId === chat.cityId).length + 1 : chat.memberIds.length

  function send() {
    sendMessage(chat!.id, text)
    setText('')
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar back="/community" title={chat.name} />
      <p className="border-b border-sand-200 bg-sand-50 px-4 py-1.5 text-sm text-ink-2">{plural(size, 'member')} in this chat</p>

      {event && spot && (
        <Link to={`/e/${event.id}`} className="flex items-center gap-3 border-b border-sand-200 bg-sun-50 px-4 py-3 active:bg-sun-100">
          <CalendarDays size={22} className="shrink-0" aria-hidden />
          <span className="flex-1">
            <span className="block font-bold">
              {fmtDate(event.startsAt)}, {fmtTime(event.startsAt)}
            </span>
            <span className="block text-ink-2">{event.meetingPoint}</span>
          </span>
          <ChevronRight size={22} className="text-ink-2" aria-hidden />
        </Link>
      )}

      <ol className="flex-1 space-y-3 px-4 py-4">
        {messages.length === 0 && <li className="py-10 text-center text-ink-2">No messages yet. Say hello.</li>}
        {messages.map((m, i) => {
          const mine = m.authorId === 'me'
          const who = person(db, m.authorId)
          const sameAsBefore = i > 0 && messages[i - 1].authorId === m.authorId
          return (
            <li key={m.id} className={cx('flex items-end gap-2', mine && 'flex-row-reverse')}>
              {!mine && <span className={sameAsBefore ? 'invisible' : ''}><Avatar who={who} size={36} /></span>}
              <div className={cx('max-w-[78%]', mine && 'text-right')}>
                {!mine && !sameAsBefore && (
                  <p className="mb-0.5 flex items-center gap-1 text-sm font-semibold text-ink-2">
                    {who.firstName}
                    {who.verified && <VerifiedTick size={14} />}
                  </p>
                )}
                <p
                  className={cx(
                    'inline-block rounded-2xl px-3.5 py-2.5 text-left',
                    mine ? 'rounded-br-md bg-sea-700 text-white' : 'rounded-bl-md border border-sand-300 bg-white',
                  )}
                >
                  {m.text}
                </p>
                <p className="mt-0.5 text-xs text-ink-2">{fmtChatTime(m.at)}</p>
              </div>
            </li>
          )
        })}
      </ol>

      <div className="sticky bottom-0 border-t-2 border-sand-200 bg-white px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
        {joined ? (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
          >
            <label className="flex-1">
              <span className="sr-only">Message</span>
              <input
                className="block min-h-13 w-full rounded-full border-2 border-sand-300 bg-sand-50 px-4 text-lg placeholder:text-sand-400 focus:border-sea-700 focus:outline-none"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write a message"
                maxLength={400}
              />
            </label>
            <button
              type="submit"
              aria-label="Send"
              disabled={!text.trim()}
              className="flex h-13 w-13 shrink-0 items-center justify-center rounded-full bg-sea-700 text-white active:bg-sea-800 disabled:bg-sand-300"
            >
              <Send size={22} />
            </button>
          </form>
        ) : (
          <Button onClick={() => joinChat(chat.id)}>Join this group to write</Button>
        )}
      </div>
    </div>
  )
}
