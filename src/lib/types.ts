export type Density = 'none' | 'light' | 'medium' | 'heavy'
export type Confidence = 'low' | 'medium' | 'high'
export type SpotStatus = 'needs_cleanup' | 'scheduled' | 'cleaned'

/** Result for one photo. This is the exact JSON shape a vision model must return. */
export interface PhotoAnalysis {
  density: Density
  itemsVisibleEstimate: number
  types: string[]
  hazards: string[]
  usable: boolean
  confidence: Confidence
  note: string
}

export interface Analysis {
  photos: PhotoAnalysis[]
  overallDensity: Density
  dominantTypes: string[]
  hazards: string[]
}

export interface Photo {
  id: string
  /** Relative URL of a bundled sample photo, or a data URL for an uploaded one. */
  src: string
  /** ISO time the picture was taken. */
  takenAt: string
}

export interface Range {
  low: number
  high: number
}

export interface Estimate {
  areaM2: number
  bags: Range
  personHours: Range
  people: Range
  hours: Range
  inputs: {
    lengthM: number
    widthM: number
    density: Density
    bagsPer100M2: number
    bagsPerPersonHour: number
    sessionHours: number
  }
}

export interface CleanupResult {
  people: number
  hours: number
  bags: number
  weightKg?: number
  afterPhoto?: Photo
  loggedAt: string
  /** The estimate as it stood when the cleanup was logged, kept for estimate vs actual. */
  estimate: Estimate
}

export interface Spot {
  id: string
  cityId: string
  name: string
  lat: number
  lng: number
  lengthM: number
  widthM: number
  note?: string
  photos: Photo[]
  analysis: Analysis
  status: SpotStatus
  reportedBy: string
  reportedAt: string
  eventId?: string
  result?: CleanupResult
}

export interface Attendee {
  /** First name only. This is all the public page ever shows. */
  name: string
  memberId?: string
}

export interface CleanupEvent {
  id: string
  spotId: string
  cityId: string
  /** ISO date-time of the start. */
  startsAt: string
  meetingPoint: string
  organizerId: string
  attendees: Attendee[]
  chatId?: string
  createdAt: string
}

export interface City {
  id: string
  name: string
  country: string
  lat: number
  lng: number
  zoom: number
  /** Members beyond the handful that are seeded by name. */
  extraMembers: number
}

export interface Member {
  id: string
  firstName: string
  cityId: string
  verified: boolean
  color: string
  joinedAt: string
}

export interface Profile {
  id: 'me'
  firstName: string
  photo?: string
  cityId: string
  verified: boolean
  phone?: string
  color: string
  joinedAt: string
}

export interface Chat {
  id: string
  cityId: string
  name: string
  kind: 'everyone' | 'event' | 'group'
  eventId?: string
  memberIds: string[]
  createdBy: string
  createdAt: string
  /** Demo only: a seeded member has already answered the user here. */
  replied?: boolean
}

export interface Message {
  id: string
  chatId: string
  authorId: string
  text: string
  at: string
}

export interface Calibration {
  bagsPerPersonHour: number
  /** Number of logged cleanups folded into the average. */
  samples: number
}

export interface Db {
  version: number
  profile: Profile | null
  cities: City[]
  members: Member[]
  spots: Spot[]
  events: CleanupEvent[]
  chats: Chat[]
  messages: Message[]
  calibration: Calibration
  /** chatId -> ISO time the user last opened it. */
  lastRead: Record<string, string>
  /** Last device position, if the user allowed it. */
  location?: { lat: number; lng: number }
}
