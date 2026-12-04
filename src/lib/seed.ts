import { analyzePhotosSync } from './analyze'
import { DEFAULT_WIDTH_M, INITIAL_CALIBRATION, estimateCleanup, updateCalibration } from './estimate'
import { samplePhoto } from './images'
import type { Attendee, Chat, City, CleanupEvent, Db, Member, Message, Photo, Spot, SpotStatus } from './types'

/*
 * Sample data for the mockup. Everything here is invented. Dates are relative
 * to "now" so a scheduled cleanup is always a few days ahead.
 */

export const DB_VERSION = 3
export const FALLBACK_CITY_ID = 'koh-phangan'

const AVATAR_COLORS = ['#0B5C6B', '#A33217', '#8A5A00', '#23633D', '#3E5C8A', '#7A3E5E', '#4F5D2F', '#8C4A2F']

const HOUR = 3600 * 1000
const DAY = 24 * HOUR

function daysAgo(days: number, hour = 9, minute = 0): string {
  const d = new Date(Date.now() - days * DAY)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString()

/** The next given weekday (0 = Sunday) that is at least minDaysAhead away. */
function nextWeekday(weekday: number, hour: number, minute: number, minDaysAhead = 2): string {
  const d = new Date()
  d.setDate(d.getDate() + minDaysAhead)
  while (d.getDay() !== weekday) d.setDate(d.getDate() + 1)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

const CITIES: City[] = [
  { id: 'koh-phangan', name: 'Koh Phangan', country: 'Thailand', lat: 9.738, lng: 100.014, zoom: 12, extraMembers: 198 },
  { id: 'koh-samui', name: 'Koh Samui', country: 'Thailand', lat: 9.512, lng: 100.013, zoom: 11, extraMembers: 341 },
  { id: 'koh-tao', name: 'Koh Tao', country: 'Thailand', lat: 10.095, lng: 99.838, zoom: 13, extraMembers: 87 },
  { id: 'phuket', name: 'Phuket', country: 'Thailand', lat: 7.88, lng: 98.392, zoom: 11, extraMembers: 512 },
  { id: 'krabi', name: 'Krabi', country: 'Thailand', lat: 8.032, lng: 98.822, zoom: 12, extraMembers: 64 },
  { id: 'koh-lanta', name: 'Koh Lanta', country: 'Thailand', lat: 7.62, lng: 99.06, zoom: 12, extraMembers: 23 },
]

const MEMBER_NAMES: Record<string, string[]> = {
  'koh-phangan': ['Nok', 'Somchai', 'Anna', 'Pieter', 'Marta', 'Dao', 'James', 'Lena', 'Kai', 'Ploy', 'Tom', 'Sofie', 'Niran', 'Claire'],
  'koh-samui': ['Tida', 'Mark', 'Elena', 'Chai', 'Olivia', 'Ben'],
  'koh-tao': ['Fon', 'Lucas', 'Mia', 'Arthit'],
  phuket: ['Kanya', 'David', 'Julia'],
  krabi: ['Suda', 'Peter'],
  'koh-lanta': ['Malee', 'Erik'],
}

const memberId = (cityId: string, name: string) => `${cityId}-${name.toLowerCase()}`

function buildMembers(cityId: string, names: string[]): Member[] {
  return names.map((firstName, i) => ({
    id: memberId(cityId, firstName),
    firstName,
    cityId,
    // Most seeded members are verified; a few are not, so the tick means something.
    verified: i % 5 !== 4,
    color: AVATAR_COLORS[i % AVATAR_COLORS.length],
    joinedAt: daysAgo(30 + i * 17),
  }))
}

interface SpotSeed {
  id: string
  cityId: string
  name: string
  lat: number
  lng: number
  lengthM: number
  note: string
  /** Sample photo names with how many days ago each was taken. */
  shots: [name: string, daysAgo: number, hour: number, minute: number][]
  status: SpotStatus
  reportedBy: string
}

const SPOT_SEEDS: SpotSeed[] = [
  {
    id: 'haad-rin',
    cityId: 'koh-phangan',
    name: 'Haad Rin, Sunrise Beach',
    lat: 9.6772,
    lng: 100.0686,
    lengthM: 180,
    note: 'Worst at the south end, near the rocks.',
    shots: [['a-heavy-1', 1, 6, 42], ['a-heavy-2', 1, 6, 44], ['a-medium-1', 1, 6, 47], ['a-medium-2', 1, 6, 51]],
    status: 'needs_cleanup',
    reportedBy: 'james',
  },
  {
    id: 'thong-sala',
    cityId: 'koh-phangan',
    name: 'Thong Sala, by the pier',
    lat: 9.7078,
    lng: 99.9905,
    lengthM: 220,
    note: 'Comes in with every ferry wash. Parking by the blue gate.',
    shots: [['b-medium-1', 3, 17, 10], ['b-medium-2', 3, 17, 12], ['b-light-1', 3, 17, 15], ['b-heavy-1', 3, 17, 19]],
    status: 'scheduled',
    reportedBy: 'nok',
  },
  {
    id: 'srithanu',
    cityId: 'koh-phangan',
    name: 'Srithanu, Zen Beach',
    lat: 9.7571,
    lng: 99.9619,
    lengthM: 140,
    note: 'Mostly small bits. Good one for a sunset walk.',
    shots: [['c-light-1', 0, 7, 30], ['c-light-2', 0, 7, 32], ['c-medium-1', 0, 7, 36]],
    status: 'needs_cleanup',
    reportedBy: 'anna',
  },
  {
    id: 'ban-tai',
    cityId: 'koh-phangan',
    name: 'Ban Tai beach',
    lat: 9.6978,
    lng: 100.029,
    lengthM: 160,
    note: 'Low tide is best. Lots caught in the roots.',
    shots: [['f-medium-1', 5, 16, 5], ['f-medium-2', 5, 16, 8], ['f-light-1', 5, 16, 11]],
    status: 'scheduled',
    reportedBy: 'kai',
  },
  {
    id: 'chaloklum',
    cityId: 'koh-phangan',
    name: 'Chaloklum bay',
    lat: 9.7893,
    lng: 100.0008,
    lengthM: 160,
    note: 'Old nets tangled near the boats.',
    shots: [['d-medium-1', 12, 8, 20], ['d-medium-2', 12, 8, 22], ['d-heavy-1', 12, 8, 26]],
    status: 'cleaned',
    reportedBy: 'somchai',
  },
  {
    id: 'haad-yao',
    cityId: 'koh-phangan',
    name: 'Haad Yao, north end',
    lat: 9.7741,
    lng: 99.9617,
    lengthM: 200,
    note: 'Storm debris after the weekend. One tyre.',
    shots: [['e-heavy-1', 26, 9, 2], ['e-heavy-2', 26, 9, 4], ['e-medium-1', 26, 9, 9], ['e-medium-2', 26, 9, 12]],
    status: 'cleaned',
    reportedBy: 'marta',
  },
  {
    id: 'lamai',
    cityId: 'koh-samui',
    name: 'Lamai, by the boulders',
    lat: 9.464,
    lng: 100.048,
    lengthM: 120,
    note: 'Collects between the rocks.',
    shots: [['g-medium-1', 24, 10, 0], ['g-light-1', 24, 10, 3], ['g-medium-2', 24, 10, 7]],
    status: 'cleaned',
    reportedBy: 'tida',
  },
  {
    id: 'bophut',
    cityId: 'koh-samui',
    name: "Bophut, Fisherman's Village",
    lat: 9.561,
    lng: 100.026,
    lengthM: 240,
    note: 'Heavy after the night market.',
    shots: [['h-heavy-1', 2, 7, 15], ['h-medium-1', 2, 7, 18], ['h-heavy-2', 2, 7, 21]],
    status: 'needs_cleanup',
    reportedBy: 'mark',
  },
  {
    id: 'sairee',
    cityId: 'koh-tao',
    name: 'Sairee beach, north cove',
    lat: 10.099,
    lng: 99.8265,
    lengthM: 100,
    note: 'Small plastics in the corners of the cove.',
    shots: [['i-light-1', 4, 15, 40], ['i-medium-1', 4, 15, 43], ['i-light-2', 4, 15, 47]],
    status: 'needs_cleanup',
    reportedBy: 'fon',
  },
]

function buildSpot(seed: SpotSeed): Spot {
  const photos: Photo[] = seed.shots.map(([name, days, hour, minute]) => ({
    id: `${seed.id}-${name}`,
    src: samplePhoto(name),
    takenAt: daysAgo(days, hour, minute),
  }))
  return {
    id: seed.id,
    cityId: seed.cityId,
    name: seed.name,
    lat: seed.lat,
    lng: seed.lng,
    lengthM: seed.lengthM,
    widthM: DEFAULT_WIDTH_M,
    note: seed.note,
    photos,
    analysis: analyzePhotosSync(photos),
    status: seed.status,
    reportedBy: memberId(seed.cityId, seed.reportedBy),
    reportedAt: photos[photos.length - 1].takenAt,
  }
}

const attendees = (cityId: string, names: string[], guests: string[] = []): Attendee[] => [
  ...names.map((name) => ({ name, memberId: memberId(cityId, name) })),
  ...guests.map((name) => ({ name })),
]

interface PastCleanup {
  spotId: string
  daysAgo: number
  organizer: string
  people: string[]
  guests: string[]
  hours: number
  bags: number
  weightKg?: number
  afterShot: string
  meetingPoint: string
}

const PAST: PastCleanup[] = [
  {
    spotId: 'haad-yao',
    daysAgo: 23,
    organizer: 'Marta',
    people: ['Marta', 'Nok', 'Somchai', 'Pieter', 'Dao', 'James', 'Lena', 'Kai', 'Ploy', 'Tom', 'Sofie', 'Niran'],
    guests: ['Mali', 'Oliver', 'Greta', 'Sam'],
    hours: 2.5,
    bags: 58,
    weightKg: 310,
    afterShot: 'e-clean',
    meetingPoint: 'North end, by the big rocks',
  },
  {
    spotId: 'chaloklum',
    daysAgo: 9,
    organizer: 'Somchai',
    people: ['Somchai', 'Nok', 'Anna', 'Dao', 'Tom', 'Claire', 'Niran'],
    guests: ['Bee', 'Hans'],
    hours: 2,
    bags: 31,
    weightKg: 142,
    afterShot: 'd-clean',
    meetingPoint: 'Chaloklum pier, the sea end',
  },
  {
    spotId: 'lamai',
    daysAgo: 20,
    organizer: 'Tida',
    people: ['Tida', 'Mark', 'Elena', 'Chai', 'Olivia'],
    guests: ['Noi'],
    hours: 2,
    bags: 17,
    afterShot: 'g-clean',
    meetingPoint: 'Car park behind the boulders',
  },
]

interface ChatSeed {
  id: string
  cityId: string
  name: string
  kind: Chat['kind']
  eventId?: string
  members: string[]
  createdBy: string
  lines: [author: string, hoursAgo: number, text: string][]
}

const CHAT_SEEDS: ChatSeed[] = [
  {
    id: 'kp-everyone',
    cityId: 'koh-phangan',
    name: 'Koh Phangan, everyone',
    kind: 'everyone',
    members: MEMBER_NAMES['koh-phangan'],
    createdBy: 'Nok',
    lines: [
      ['Nok', 26, 'Morning all. Big tide last night, Haad Rin is a mess again.'],
      ['James', 25, 'Saw it on my walk. Reported it with photos, the plan is up.'],
      ['Marta', 22, 'I can bring 20 rice sacks from the shop if we set a date.'],
      ['Dao', 5, 'Thong Sala cleanup is on for Saturday 8am. A few more hands would help.'],
      ['Somchai', 3, 'Thank you to everyone who came to Chaloklum. 31 bags. The fishermen noticed.'],
    ],
  },
  {
    id: 'kp-thong-sala',
    cityId: 'koh-phangan',
    name: 'Thong Sala, Saturday cleanup',
    kind: 'event',
    eventId: 'ev-thong-sala',
    members: ['Nok', 'Pieter', 'Marta', 'Dao', 'James', 'Lena'],
    createdBy: 'Nok',
    lines: [
      ['Nok', 30, 'Meeting at the blue gate next to the pier car park. I will bring gloves for ten.'],
      ['Pieter', 28, 'I have two grabbers and a wheelbarrow.'],
      ['Lena', 20, 'Bringing water and fruit for afterwards.'],
      ['Dao', 6, 'The council truck will take the bags at 10:30 if we stack them by the gate.'],
    ],
  },
  {
    id: 'kp-ban-tai',
    cityId: 'koh-phangan',
    name: 'Ban Tai, Sunday cleanup',
    kind: 'event',
    eventId: 'ev-ban-tai',
    members: ['Kai', 'Anna', 'Sofie'],
    createdBy: 'Kai',
    lines: [
      ['Kai', 40, 'Low tide is around 4:30pm, so that is when we start.'],
      ['Sofie', 31, 'Good for me. I will bring the big sieve for the small bits.'],
    ],
  },
  {
    id: 'kp-srithanu',
    cityId: 'koh-phangan',
    name: 'Srithanu regulars',
    kind: 'group',
    members: ['Anna', 'Kai', 'Sofie', 'Lena', 'Tom'],
    createdBy: 'Anna',
    lines: [
      ['Anna', 9, 'Sunset walk and pick on Sunday? Zen Beach only has light litter.'],
      ['Tom', 8, 'In. 5pm at the usual spot?'],
      ['Lena', 7, 'Yes. I will bring the bucket.'],
    ],
  },
  {
    id: 'ks-everyone',
    cityId: 'koh-samui',
    name: 'Koh Samui, everyone',
    kind: 'everyone',
    members: MEMBER_NAMES['koh-samui'],
    createdBy: 'Tida',
    lines: [
      ['Tida', 50, 'Lamai is done. 17 bags with six of us.'],
      ['Mark', 12, 'Bophut is bad after the night market. I have put photos up.'],
    ],
  },
  {
    id: 'kt-everyone',
    cityId: 'koh-tao',
    name: 'Koh Tao, everyone',
    kind: 'everyone',
    members: MEMBER_NAMES['koh-tao'],
    createdBy: 'Fon',
    lines: [['Fon', 18, 'North cove at Sairee needs a small group. An hour would do it.']],
  },
  {
    id: 'ph-everyone',
    cityId: 'phuket',
    name: 'Phuket, everyone',
    kind: 'everyone',
    members: MEMBER_NAMES.phuket,
    createdBy: 'Kanya',
    lines: [['Kanya', 70, 'Welcome. Report the first spot and we will get going.']],
  },
  {
    id: 'kr-everyone',
    cityId: 'krabi',
    name: 'Krabi, everyone',
    kind: 'everyone',
    members: MEMBER_NAMES.krabi,
    createdBy: 'Suda',
    lines: [['Suda', 90, 'Welcome to the Krabi group.']],
  },
  {
    id: 'kl-everyone',
    cityId: 'koh-lanta',
    name: 'Koh Lanta, everyone',
    kind: 'everyone',
    members: MEMBER_NAMES['koh-lanta'],
    createdBy: 'Malee',
    lines: [['Malee', 100, 'Welcome to the Koh Lanta group.']],
  },
]

function buildChats(): { chats: Chat[]; messages: Message[] } {
  const chats: Chat[] = []
  const messages: Message[] = []
  for (const seed of CHAT_SEEDS) {
    chats.push({
      id: seed.id,
      cityId: seed.cityId,
      name: seed.name,
      kind: seed.kind,
      eventId: seed.eventId,
      memberIds: seed.members.map((name) => memberId(seed.cityId, name)),
      createdBy: memberId(seed.cityId, seed.createdBy),
      createdAt: hoursAgo(seed.lines[0][1] + 1),
    })
    seed.lines.forEach(([author, hours, text], i) => {
      messages.push({ id: `${seed.id}-${i}`, chatId: seed.id, authorId: memberId(seed.cityId, author), text, at: hoursAgo(hours) })
    })
  }
  return { chats, messages }
}

export function buildSeed(): Db {
  const members = Object.entries(MEMBER_NAMES).flatMap(([cityId, names]) => buildMembers(cityId, names))
  const spots = SPOT_SEEDS.map(buildSpot)
  const spot = (id: string) => spots.find((s) => s.id === id)!
  const events: CleanupEvent[] = []
  let calibration = INITIAL_CALIBRATION

  // Past cleanups, oldest first, each one nudging the pace a little.
  for (const past of [...PAST].sort((a, b) => b.daysAgo - a.daysAgo)) {
    const s = spot(past.spotId)
    const eventId = `ev-${s.id}`
    const people = attendees(s.cityId, past.people, past.guests)
    const estimate = estimateCleanup({
      lengthM: s.lengthM,
      widthM: s.widthM,
      density: s.analysis.overallDensity,
      bagsPerPersonHour: calibration.bagsPerPersonHour,
    })
    events.push({
      id: eventId,
      spotId: s.id,
      cityId: s.cityId,
      startsAt: daysAgo(past.daysAgo, 8, 0),
      meetingPoint: past.meetingPoint,
      organizerId: memberId(s.cityId, past.organizer),
      attendees: people,
      createdAt: daysAgo(past.daysAgo + 4),
    })
    s.eventId = eventId
    s.result = {
      people: people.length,
      hours: past.hours,
      bags: past.bags,
      weightKg: past.weightKg,
      afterPhoto: { id: `${s.id}-after`, src: samplePhoto(past.afterShot), takenAt: daysAgo(past.daysAgo, 10, 40) },
      loggedAt: daysAgo(past.daysAgo, 11, 0),
      estimate,
    }
    calibration = updateCalibration(calibration, { people: people.length, hours: past.hours, bags: past.bags })
  }

  events.push(
    {
      id: 'ev-thong-sala',
      spotId: 'thong-sala',
      cityId: 'koh-phangan',
      startsAt: nextWeekday(6, 8, 0),
      meetingPoint: 'Blue gate next to the pier car park',
      organizerId: memberId('koh-phangan', 'Nok'),
      attendees: attendees('koh-phangan', ['Nok', 'Pieter', 'Marta', 'Dao', 'James', 'Lena']),
      chatId: 'kp-thong-sala',
      createdAt: daysAgo(2),
    },
    {
      id: 'ev-ban-tai',
      spotId: 'ban-tai',
      cityId: 'koh-phangan',
      startsAt: nextWeekday(0, 16, 30, 3),
      meetingPoint: 'Beach end of the Ban Tai pier road',
      organizerId: memberId('koh-phangan', 'Kai'),
      attendees: attendees('koh-phangan', ['Kai', 'Anna', 'Sofie']),
      chatId: 'kp-ban-tai',
      createdAt: daysAgo(4),
    },
  )
  spot('thong-sala').eventId = 'ev-thong-sala'
  spot('ban-tai').eventId = 'ev-ban-tai'

  return {
    version: DB_VERSION,
    profile: null,
    cities: CITIES.map((c) => ({ ...c })),
    members,
    spots,
    events,
    ...buildChats(),
    calibration,
    lastRead: {},
  }
}

/*
 * A community for somewhere that is not on the list yet. Five sample spots in
 * mixed states are scattered around the given position so the app is not empty.
 * They reuse the sample photos; the positions are not real beaches.
 */
const LOCAL_SPOTS: { name: string; dLat: number; dLng: number; scene: string; status: SpotStatus; lengthM: number }[] = [
  { name: 'North beach', dLat: 0.011, dLng: -0.004, scene: 'j', status: 'needs_cleanup', lengthM: 180 },
  { name: 'Harbour side', dLat: -0.004, dLng: 0.009, scene: 'b', status: 'scheduled', lengthM: 200 },
  { name: 'River mouth', dLat: 0.005, dLng: 0.014, scene: 'f', status: 'needs_cleanup', lengthM: 120 },
  { name: 'South cove', dLat: -0.012, dLng: -0.007, scene: 'i', status: 'cleaned', lengthM: 100 },
  { name: 'Dune path', dLat: -0.002, dLng: -0.015, scene: 'h', status: 'needs_cleanup', lengthM: 220 },
]

export function addLocalCity(db: Db, name: string, lat: number, lng: number): string {
  const cityId = `local-${Date.now().toString(36)}`
  db.cities.push({ id: cityId, name, country: 'Your area', lat, lng, zoom: 13, extraMembers: 0 })
  const names = ['Eva', 'Mark', 'Ines', 'Paul', 'Sara', 'Jon']
  db.members.push(...buildMembers(cityId, names))

  LOCAL_SPOTS.forEach((local, i) => {
    const shots: SpotSeed['shots'] =
      local.scene === 'j'
        ? [['j-heavy-1', 1, 8, 10], ['j-medium-1', 1, 8, 12], ['j-heavy-2', 1, 8, 15]]
        : [[`${local.scene}-medium-1`, 2 + i, 9, 0], [`${local.scene}-light-1`, 2 + i, 9, 3], [`${local.scene}-medium-2`, 2 + i, 9, 6]]
    const s = buildSpot({
      id: `${cityId}-${i}`,
      cityId,
      name: local.name,
      lat: lat + local.dLat,
      lng: lng + local.dLng,
      lengthM: local.lengthM,
      note: 'Sample spot. The position is not a real beach.',
      shots,
      status: local.status,
      reportedBy: names[i % names.length],
    })
    if (local.status === 'scheduled') {
      const eventId = `ev-${s.id}`
      db.events.push({
        id: eventId,
        spotId: s.id,
        cityId,
        startsAt: nextWeekday(6, 9, 0),
        meetingPoint: 'At the pin on the map',
        organizerId: memberId(cityId, 'Eva'),
        attendees: attendees(cityId, ['Eva', 'Paul', 'Sara']),
        createdAt: daysAgo(1),
      })
      s.eventId = eventId
    }
    if (local.status === 'cleaned') {
      const eventId = `ev-${s.id}`
      const people = attendees(cityId, ['Ines', 'Jon', 'Mark', 'Eva'])
      db.events.push({
        id: eventId,
        spotId: s.id,
        cityId,
        startsAt: daysAgo(8, 9, 0),
        meetingPoint: 'At the pin on the map',
        organizerId: memberId(cityId, 'Ines'),
        attendees: people,
        createdAt: daysAgo(12),
      })
      s.eventId = eventId
      s.result = {
        people: people.length,
        hours: 1.5,
        bags: 6,
        afterPhoto: { id: `${s.id}-after`, src: samplePhoto(`${local.scene}-clean`), takenAt: daysAgo(8, 11, 0) },
        loggedAt: daysAgo(8, 11, 30),
        estimate: estimateCleanup({ lengthM: s.lengthM, widthM: s.widthM, density: s.analysis.overallDensity }),
      }
    }
    db.spots.push(s)
  })

  const chatId = `${cityId}-everyone`
  db.chats.push({
    id: chatId,
    cityId,
    name: `${name}, everyone`,
    kind: 'everyone',
    memberIds: names.map((n) => memberId(cityId, n)),
    createdBy: memberId(cityId, 'Eva'),
    createdAt: daysAgo(14),
  })
  db.messages.push({
    id: `${chatId}-0`,
    chatId,
    authorId: memberId(cityId, 'Eva'),
    text: `Welcome to the ${name} group. Report a spot and we will get going.`,
    at: hoursAgo(20),
  })
  return cityId
}
