import { CalendarDays, ChartNoAxesColumn, MapPin, MessagesSquare } from 'lucide-react'
import type { ReactNode } from 'react'
import { NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { isInChat, unreadCount, useDb } from '../lib/store'
import { cx } from './ui'

/** The phone-width column every screen sits in. On a desktop it is centred. */
export function Frame({ children }: { children: ReactNode }) {
  return <div className="relative mx-auto min-h-dvh w-full max-w-[480px] bg-sand-50 shadow-[0_0_0_1px_var(--color-sand-300)]">{children}</div>
}

const TABS = [
  { to: '/', label: 'Spots', Icon: MapPin, end: true },
  { to: '/cleanups', label: 'Cleanups', Icon: CalendarDays, end: false },
  { to: '/community', label: 'Community', Icon: MessagesSquare, end: false },
  { to: '/impact', label: 'Impact', Icon: ChartNoAxesColumn, end: false },
]

function TabBar() {
  const db = useDb()
  const unread = db.chats
    .filter((c) => c.cityId === db.profile?.cityId && isInChat(db, c))
    .reduce((sum, c) => sum + unreadCount(db, c), 0)

  return (
    <nav
      aria-label="Main"
      className="fixed bottom-0 left-1/2 z-30 w-full max-w-[480px] -translate-x-1/2 border-t-2 border-sand-200 bg-white pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="grid grid-cols-4">
        {TABS.map(({ to, label, Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              className={({ isActive }) =>
                cx(
                  'relative flex min-h-[4.25rem] flex-col items-center justify-center gap-1 text-[0.8rem] font-semibold',
                  isActive ? 'text-sea-700' : 'text-ink-2',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute top-0 h-1 w-12 rounded-b bg-sea-700" aria-hidden />}
                  <span className="relative">
                    <Icon size={26} strokeWidth={isActive ? 2.5 : 2} aria-hidden />
                    {label === 'Community' && unread > 0 && (
                      <span className="absolute -top-1.5 -right-3 flex h-5 min-w-5 items-center justify-center rounded-full bg-coral-600 px-1 text-xs font-bold text-white">
                        {unread}
                      </span>
                    )}
                  </span>
                  {label}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Signed-in area with the tab bar. Sends new people to the welcome screen. */
export function TabsLayout() {
  const db = useDb()
  const location = useLocation()
  if (!db.profile) return <Navigate to="/welcome" replace state={{ from: location.pathname }} />
  return (
    <Frame>
      <div className="pb-24">
        <Outlet />
      </div>
      <TabBar />
    </Frame>
  )
}

/** Signed-in screens without the tab bar (focused tasks). */
export function TaskLayout() {
  const db = useDb()
  if (!db.profile) return <Navigate to="/welcome" replace />
  return (
    <Frame>
      <Outlet />
    </Frame>
  )
}
