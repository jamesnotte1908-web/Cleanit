import { ChevronRight, MessagesSquare, Plus, Users } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar, Button, LinkButton, Section, TopBar, VerifiedTick } from '../components/ui'
import { fmtChatTime, plural } from '../lib/format'
import { isInChat, joinChat, memberCount, myCity, person, unreadCount, updateProfile, useDb } from '../lib/store'
import type { Chat, Db } from '../lib/types'

function lastMessage(db: Db, chat: Chat) {
  const all = db.messages.filter((m) => m.chatId === chat.id)
  return all[all.length - 1]
}

export default function Community() {
  const db = useDb()
  const navigate = useNavigate()
  const city = myCity(db)
  const chats = db.chats.filter((c) => c.cityId === city.id)
  const mine = chats
    .filter((c) => isInChat(db, c))
    .sort((a, b) => (lastMessage(db, b)?.at ?? b.createdAt).localeCompare(lastMessage(db, a)?.at ?? a.createdAt))
  // Cleanup chats are joined by joining the cleanup, so only open groups are offered here.
  const others = chats.filter((c) => c.kind === 'group' && !isInChat(db, c))
  const members = db.members.filter((m) => m.cityId === city.id)
  const otherCities = db.cities.filter((c) => c.id !== city.id)

  return (
    <>
      <TopBar title="Community" />
      <div className="px-4 pt-4">
        <div className="rounded-2xl bg-sea-800 p-5 text-white">
          <p className="text-sea-100">Your community</p>
          <h2 className="mt-0.5 text-3xl font-extrabold">{city.name}</h2>
          <p className="mt-2 flex items-center gap-2 text-lg">
            <Users size={20} aria-hidden />
            {plural(memberCount(db, city), 'member')}
          </p>
        </div>

        <Section
          title="Your chats"
          action={
            <LinkButton to="/community/new" small icon={<Plus size={20} />}>
              New group
            </LinkButton>
          }
        >
          <ul className="divide-y divide-sand-200 overflow-hidden rounded-2xl border border-sand-300 bg-white">
            {mine.map((chat) => {
              const last = lastMessage(db, chat)
              const unread = unreadCount(db, chat)
              return (
                <li key={chat.id}>
                  <Link to={`/chat/${chat.id}`} className="flex items-center gap-3 p-3.5 active:bg-sand-100">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-sea-100 text-sea-800">
                      {chat.kind === 'everyone' ? <Users size={24} aria-hidden /> : <MessagesSquare size={24} aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-lg font-bold">{chat.name}</span>
                        {last && <span className="shrink-0 text-sm text-ink-2">{fmtChatTime(last.at)}</span>}
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-ink-2">
                          {last ? `${last.authorId === 'me' ? 'You' : person(db, last.authorId).firstName}: ${last.text}` : 'No messages yet'}
                        </span>
                        {unread > 0 && (
                          <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-coral-600 px-1.5 text-sm font-bold text-white" aria-label={`${unread} new`}>
                            {unread}
                          </span>
                        )}
                      </span>
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </Section>

        {others.length > 0 && (
          <Section title="More groups here">
            <ul className="divide-y divide-sand-200 overflow-hidden rounded-2xl border border-sand-300 bg-white">
              {others.map((chat) => (
                <li key={chat.id} className="flex items-center gap-3 p-3.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold">{chat.name}</span>
                    <span className="block text-ink-2">{plural(chat.memberIds.length, 'member')}</span>
                  </span>
                  <Button
                    small
                    variant="secondary"
                    onClick={() => {
                      joinChat(chat.id)
                      navigate(`/chat/${chat.id}`)
                    }}
                  >
                    Join
                  </Button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="People">
          <ul className="grid grid-cols-4 gap-x-2 gap-y-4">
            {members.slice(0, 11).map((m) => (
              <li key={m.id} className="flex flex-col items-center gap-1.5 text-center">
                <Avatar who={m} size={56} />
                <span className="flex items-center gap-1 text-[0.95rem] font-semibold">
                  {m.firstName}
                  {m.verified && <VerifiedTick size={15} />}
                </span>
              </li>
            ))}
            {city.extraMembers + Math.max(0, members.length - 11) > 0 && (
              <li className="flex flex-col items-center gap-1.5 text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-sand-200 font-display font-bold">
                  +{city.extraMembers + Math.max(0, members.length - 11)}
                </span>
                <span className="text-[0.95rem] text-ink-2">more</span>
              </li>
            )}
          </ul>
          <p className="mt-4 flex items-center gap-1.5 text-ink-2">
            <VerifiedTick size={17} /> means the member confirmed their phone number.
          </p>
        </Section>

        <Section title="Other communities">
          <ul className="divide-y divide-sand-200 overflow-hidden rounded-2xl border border-sand-300 bg-white">
            {otherCities.map((c) => {
              const spots = db.spots.filter((s) => s.cityId === c.id).length
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => {
                      updateProfile({ cityId: c.id })
                      window.scrollTo(0, 0)
                    }}
                    className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-sand-100"
                  >
                    <span className="flex-1">
                      <span className="block text-lg font-bold">{c.name}</span>
                      <span className="block text-ink-2">
                        {plural(memberCount(db, c), 'member')}, {spots ? plural(spots, 'spot') : 'no spots yet'}
                      </span>
                    </span>
                    <span className="font-semibold text-sea-700">Switch</span>
                    <ChevronRight size={22} className="text-ink-2" aria-hidden />
                  </button>
                </li>
              )
            })}
          </ul>
        </Section>
      </div>
    </>
  )
}
