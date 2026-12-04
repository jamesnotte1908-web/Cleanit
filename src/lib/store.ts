import { useSyncExternalStore } from 'react'
import { analyzePhotos } from './analyze'
import { DEFAULT_WIDTH_M, estimateCleanup, updateCalibration } from './estimate'
import { DB_VERSION, addLocalCity, buildSeed } from './seed'
import type { Analysis, Chat, City, CleanupEvent, Db, Estimate, Member, Photo, Profile, Spot } from './types'

/*
 * The whole mockup lives in one localStorage entry. No server, no accounts.
 * Screens read with useDb() and change things through the functions below.
 */

const KEY = 'tidecrew.db'

function load(): Db {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Db
      if (parsed.version === DB_VERSION) return parsed
    }
  } catch {
    // Unreadable or blocked storage: fall through to fresh sample data.
  }
  return buildSeed()
}

let db: Db = load()
const listeners = new Set<() => void>()
const toastListeners = new Set<(text: string) => void>()

export function toast(text: string) {
  toastListeners.forEach((l) => l(text))
}
export function onToast(listener: (text: string) => void) {
  toastListeners.add(listener)
  return () => void toastListeners.delete(listener)
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db))
  } catch {
    toast('This device is out of space for photos. Reset the demo to free some.')
  }
}

function emit() {
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

// Keep two open tabs in step (the public event page is often opened in a second tab).
window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return
  db = load()
  emit()
})

export const getDb = () => db
export const useDb = () => useSyncExternalStore(subscribe, getDb)

function update(change: (draft: Db) => void) {
  const next = structuredClone(db)
  change(next)
  db = next
  persist()
  emit()
}

export const uid = () => Math.random().toString(36).slice(2, 9)

// ---------- Lookups ----------

export interface Person {
  id: string
  firstName: string
  verified: boolean
  color: string
  photo?: string
}

export function person(d: Db, id: string): Person {
  if (id === 'me' && d.profile) return d.profile
  const m: Member | undefined = d.members.find((x) => x.id === id)
  return m ?? { id, firstName: 'Someone', verified: false, color: '#40565D' }
}

export const cityById = (d: Db, id: string): City | undefined => d.cities.find((c) => c.id === id)
export const myCity = (d: Db): City => cityById(d, d.profile?.cityId ?? '') ?? d.cities[0]
export const spotById = (d: Db, id?: string): Spot | undefined => d.spots.find((s) => s.id === id)
export const eventById = (d: Db, id?: string): CleanupEvent | undefined => d.events.find((e) => e.id === id)

export function memberCount(d: Db, city: City): number {
  const named = d.members.filter((m) => m.cityId === city.id).length
  return named + city.extraMembers + (d.profile?.cityId === city.id ? 1 : 0)
}

/** Current estimate for a spot, using the pace learned so far. */
export function spotEstimate(d: Db, spot: Spot): Estimate {
  return estimateCleanup({
    lengthM: spot.lengthM,
    widthM: spot.widthM,
    density: spot.analysis.overallDensity,
    bagsPerPersonHour: d.calibration.bagsPerPersonHour,
  })
}

export const isGoing = (event: CleanupEvent) => event.attendees.some((a) => a.memberId === 'me')

export function isInChat(d: Db, chat: Chat): boolean {
  if (chat.kind === 'everyone') return d.profile?.cityId === chat.cityId
  return chat.memberIds.includes('me')
}

export function unreadCount(d: Db, chat: Chat): number {
  const since = d.lastRead[chat.id] ?? ''
  return d.messages.filter((m) => m.chatId === chat.id && m.authorId !== 'me' && m.at > since).length
}

// ---------- Profile ----------

export function createProfile(input: {
  firstName: string
  photo?: string
  cityId?: string
  newCity?: { name: string; lat: number; lng: number }
  location?: { lat: number; lng: number }
  phone?: string
  verified?: boolean
}) {
  update((d) => {
    const cityId = input.newCity
      ? addLocalCity(d, input.newCity.name, input.newCity.lat, input.newCity.lng)
      : (input.cityId ?? d.cities[0].id)
    d.profile = {
      id: 'me',
      firstName: input.firstName.trim(),
      photo: input.photo,
      cityId,
      verified: input.verified ?? false,
      phone: input.phone,
      color: '#0B5C6B',
      joinedAt: new Date().toISOString(),
    }
    if (input.location) d.location = input.location
  })
}

export function updateProfile(patch: Partial<Pick<Profile, 'firstName' | 'photo' | 'cityId' | 'verified' | 'phone'>>) {
  update((d) => {
    if (d.profile) Object.assign(d.profile, patch)
  })
}

export function setLocation(location: { lat: number; lng: number }) {
  update((d) => {
    d.location = location
  })
}

// ---------- Spots ----------

export interface NewSpotInput {
  name: string
  lat: number
  lng: number
  lengthM: number
  note?: string
  photos: Photo[]
}

/** Runs the (mock) analysis, saves the spot, and returns its id. */
export async function reportSpot(input: NewSpotInput, onProgress?: (done: number) => void): Promise<string> {
  const analysis: Analysis = await analyzePhotos(input.photos, input.lengthM, onProgress)
  const id = `spot-${uid()}`
  update((d) => {
    d.spots.unshift({
      id,
      cityId: d.profile?.cityId ?? d.cities[0].id,
      name: input.name.trim() || 'New spot',
      lat: input.lat,
      lng: input.lng,
      lengthM: input.lengthM,
      widthM: DEFAULT_WIDTH_M,
      note: input.note?.trim() || undefined,
      photos: input.photos,
      analysis,
      status: 'needs_cleanup',
      reportedBy: 'me',
      reportedAt: new Date().toISOString(),
    })
  })
  return id
}

export function setSpotWidth(spotId: string, widthM: number) {
  update((d) => {
    const s = spotById(d, spotId)
    if (s) s.widthM = widthM
  })
}

// ---------- Events ----------

export function createEvent(input: { spotId: string; startsAt: string; meetingPoint: string; withChat: boolean }): string {
  const id = `ev-${uid()}`
  update((d) => {
    const s = spotById(d, input.spotId)
    if (!s || !d.profile) return
    const event: CleanupEvent = {
      id,
      spotId: s.id,
      cityId: s.cityId,
      startsAt: input.startsAt,
      meetingPoint: input.meetingPoint.trim() || 'At the pin on the map',
      organizerId: 'me',
      attendees: [{ name: d.profile.firstName, memberId: 'me' }],
      createdAt: new Date().toISOString(),
    }
    if (input.withChat) {
      const chatId = `chat-${uid()}`
      const day = new Date(input.startsAt).toLocaleDateString('en-GB', { weekday: 'long' })
      d.chats.push({
        id: chatId,
        cityId: s.cityId,
        name: `${s.name.split(',')[0]}, ${day} cleanup`,
        kind: 'event',
        eventId: id,
        memberIds: ['me'],
        createdBy: 'me',
        createdAt: event.createdAt,
      })
      event.chatId = chatId
    }
    d.events.push(event)
    s.eventId = id
    s.status = 'scheduled'
  })
  return id
}

/** "I'm in". First name only. memberId is set when the signed-in user joins. */
export function joinEvent(eventId: string, name: string, asMe: boolean) {
  update((d) => {
    const event = eventById(d, eventId)
    if (!event) return
    if (asMe && event.attendees.some((a) => a.memberId === 'me')) return
    event.attendees.push({ name: name.trim(), memberId: asMe ? 'me' : undefined })
    const chat = d.chats.find((c) => c.id === event.chatId)
    if (asMe && chat && !chat.memberIds.includes('me')) chat.memberIds.push('me')
  })
}

export function leaveEvent(eventId: string) {
  update((d) => {
    const event = eventById(d, eventId)
    if (event) event.attendees = event.attendees.filter((a) => a.memberId !== 'me')
  })
}

export function logResult(input: {
  spotId: string
  people: number
  hours: number
  bags: number
  weightKg?: number
  afterPhoto?: Photo
}) {
  update((d) => {
    const s = spotById(d, input.spotId)
    if (!s) return
    s.result = {
      people: input.people,
      hours: input.hours,
      bags: input.bags,
      weightKg: input.weightKg,
      afterPhoto: input.afterPhoto,
      loggedAt: new Date().toISOString(),
      estimate: spotEstimate(d, s),
    }
    s.status = 'cleaned'
    // Calibration: every logged cleanup moves the pace a little.
    d.calibration = updateCalibration(d.calibration, input)
  })
}

// ---------- Chats ----------

export function createChat(name: string, memberIds: string[]): string {
  const id = `chat-${uid()}`
  update((d) => {
    d.chats.push({
      id,
      cityId: d.profile?.cityId ?? d.cities[0].id,
      name: name.trim(),
      kind: 'group',
      memberIds: ['me', ...memberIds],
      createdBy: 'me',
      createdAt: new Date().toISOString(),
    })
  })
  return id
}

export function joinChat(chatId: string) {
  update((d) => {
    const chat = d.chats.find((c) => c.id === chatId)
    if (chat && !chat.memberIds.includes('me')) chat.memberIds.push('me')
  })
}

export function markRead(chatId: string) {
  const chat = db.chats.find((c) => c.id === chatId)
  if (!chat || (db.lastRead[chatId] && unreadCount(db, chat) === 0)) return
  update((d) => {
    d.lastRead[chatId] = new Date().toISOString()
  })
}

const CANNED_REPLIES = [
  'Good to have you with us, {name}.',
  'Thanks {name}. See you there.',
  'Welcome {name}. Shout if you need a lift to the beach.',
  'Great, {name}. I will bring spare gloves.',
]

export function sendMessage(chatId: string, text: string) {
  const clean = text.trim()
  if (!clean) return
  let replyFrom: string | undefined
  update((d) => {
    const now = new Date().toISOString()
    d.messages.push({ id: `msg-${uid()}`, chatId, authorId: 'me', text: clean, at: now })
    d.lastRead[chatId] = now
    const chat = d.chats.find((c) => c.id === chatId)
    const others = chat?.memberIds.filter((id) => id !== 'me') ?? []
    if (chat && !chat.replied && others.length) {
      chat.replied = true
      replyFrom = others[Math.floor(Math.random() * others.length)]
    }
  })
  // Demo only: one scripted answer so the chat does not feel empty. No AI involved.
  if (replyFrom) {
    const authorId = replyFrom
    setTimeout(() => {
      update((d) => {
        const name = d.profile?.firstName ?? 'friend'
        const line = CANNED_REPLIES[Math.floor(Math.random() * CANNED_REPLIES.length)].replace('{name}', name)
        d.messages.push({ id: `msg-${uid()}`, chatId, authorId, text: line, at: new Date().toISOString() })
      })
    }, 1800)
  }
}

// ---------- Demo mode ----------

/** Back to the sample data. Keeps the profile unless startOver is true. */
export function resetDemo(startOver: boolean) {
  const profile = db.profile
  const location = db.location
  db = buildSeed()
  if (!startOver && profile && cityById(db, profile.cityId)) {
    db.profile = profile
    db.location = location
  }
  persist()
  emit()
}
