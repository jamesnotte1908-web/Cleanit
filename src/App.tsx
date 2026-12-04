import { useEffect } from 'react'
import { HashRouter, MemoryRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { TabsLayout, TaskLayout } from './components/Shell'
import { Toaster } from './components/ui'
import Chat from './screens/Chat'
import Cleanups from './screens/Cleanups'
import Community from './screens/Community'
import CreateEvent from './screens/CreateEvent'
import EventPublic from './screens/EventPublic'
import Home from './screens/Home'
import Impact from './screens/Impact'
import LogResults from './screens/LogResults'
import NewChat from './screens/NewChat'
import Onboarding from './screens/Onboarding'
import Profile from './screens/Profile'
import Report from './screens/Report'
import SpotScreen from './screens/Spot'
import Welcome from './screens/Welcome'

function ScrollToTop() {
  const { pathname } = useLocation()
  // Braces matter: newer browsers return a promise from scrollTo, and an effect must not return one.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

/*
 * Hash routes, so the app and its public event links work from any static host.
 * VITE_ROUTER=memory keeps routes out of the address bar, for hosts that embed
 * the app in a frame and do not allow it to change the URL.
 */
const Router = import.meta.env.VITE_ROUTER === 'memory' ? MemoryRouter : HashRouter

export default function App() {
  return (
    <Router>
      <ScrollToTop />
      <Routes>
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/join" element={<Onboarding />} />
        {/* Public: no profile needed. */}
        <Route path="/e/:id" element={<EventPublic />} />

        <Route element={<TabsLayout />}>
          <Route path="/" element={<Home />} />
          <Route path="/cleanups" element={<Cleanups />} />
          <Route path="/community" element={<Community />} />
          <Route path="/impact" element={<Impact />} />
          <Route path="/me" element={<Profile />} />
        </Route>

        <Route element={<TaskLayout />}>
          <Route path="/report" element={<Report />} />
          <Route path="/spot/:id" element={<SpotScreen />} />
          <Route path="/spot/:id/plan" element={<CreateEvent />} />
          <Route path="/spot/:id/log" element={<LogResults />} />
          <Route path="/chat/:id" element={<Chat />} />
          <Route path="/community/new" element={<NewChat />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </Router>
  )
}
