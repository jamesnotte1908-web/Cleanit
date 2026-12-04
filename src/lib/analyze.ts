import type { Analysis, Confidence, Density, PhotoAnalysis } from './types'

/*
 * Photo analysis. MOCK ONLY in this mockup: no model is called and no photo
 * leaves the device.
 *
 * analyzePhotos() is the single seam for a real provider. To wire one up,
 * replace the body with a POST to one server endpoint (for example a
 * Cloudflare Worker) that picks gemini | claude | mock from an env var and
 * returns this same JSON. Rules the vision prompt must enforce:
 *   - count only what is visible; never guess what is buried or out of frame
 *   - mark a photo unusable if it is blurry, too far away, or not an outdoor spot
 *   - flag hazards: broken glass, needles, medical waste, chemicals,
 *     heavy items needing a vehicle
 *   - return JSON only
 */

export const DENSITY_ORDER: Density[] = ['none', 'light', 'medium', 'heavy']

export const HAZARDS = {
  glass: 'Broken glass',
  needles: 'Needles',
  medical: 'Medical waste',
  chemicals: 'Chemical containers',
  heavy: 'Heavy items (vehicle needed)',
} as const

/** What each bundled sample scene shows, so the mock result matches the picture. */
const SCENE_LITTER: Record<string, { types: string[]; heavyHazard?: string }> = {
  a: { types: ['Plastic bottles', 'Cups and straws', 'Glass bottles'], heavyHazard: HAZARDS.glass },
  b: { types: ['Plastic bags', 'Plastic bottles', 'Food packaging', 'Styrofoam'] },
  c: { types: ['Bottle caps', 'Small plastic pieces', 'Flip-flops'] },
  d: { types: ['Fishing nets', 'Rope', 'Buoys and floats', 'Styrofoam'] },
  e: { types: ['Plastic bottles', 'Plastic bags', 'Styrofoam', 'Flip-flops'], heavyHazard: HAZARDS.heavy },
  f: { types: ['Plastic bags', 'Cans', 'Food packaging'] },
  g: { types: ['Plastic bottles', 'Food packaging', 'Rope'] },
  h: { types: ['Plastic bottles', 'Plastic bags', 'Cans', 'Styrofoam'], heavyHazard: HAZARDS.glass },
  i: { types: ['Small plastic pieces', 'Bottle caps', 'Plastic bottles'] },
  j: { types: ['Plastic bottles', 'Plastic bags', 'Fishing nets', 'Styrofoam'], heavyHazard: HAZARDS.glass },
}

const GENERIC_TYPES = [
  'Plastic bottles',
  'Plastic bags',
  'Food packaging',
  'Styrofoam',
  'Fishing nets',
  'Cans',
  'Bottle caps',
  'Flip-flops',
]

const ITEM_RANGE: Record<Density, [number, number]> = {
  none: [0, 0],
  light: [4, 10],
  medium: [16, 34],
  heavy: [48, 90],
}

const NOTES: Record<Density, string[]> = {
  none: ['No litter visible in this photo.'],
  light: ['A few scattered items, mostly small.', 'Light litter, spread thinly along the sand.'],
  medium: ['Steady litter along the tide line.', 'Clusters of litter where the tide stops.'],
  heavy: ['Dense litter along the tide line.', 'Heavy litter across most of the frame.'],
}

/** Small deterministic hash so the same photo always gets the same result. */
function hash(text: string): number {
  let h = 2166136261
  const step = Math.max(1, Math.floor(text.length / 4000))
  for (let i = 0; i < text.length; i += step) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function rng(seed: number) {
  let s = seed || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function between(rand: () => number, [low, high]: [number, number]) {
  return Math.round(low + rand() * (high - low))
}

function analyzeOne(src: string): PhotoAnalysis {
  const rand = rng(hash(src))
  const sample = src.match(/photos\/([a-j])-(heavy|medium|light|clean)/)

  // Bundled sample photo: the file name says what the picture shows.
  if (sample) {
    const scene = SCENE_LITTER[sample[1]]
    const density: Density = sample[2] === 'clean' ? 'none' : (sample[2] as Density)
    const typeCount = density === 'heavy' ? 3 : density === 'medium' ? 3 : density === 'light' ? 2 : 0
    const hazards = density === 'heavy' && scene.heavyHazard ? [scene.heavyHazard] : []
    return {
      density,
      itemsVisibleEstimate: between(rand, ITEM_RANGE[density]),
      types: scene.types.slice(0, typeCount),
      hazards,
      usable: true,
      confidence: density === 'light' ? 'medium' : 'high',
      note: NOTES[density][Math.floor(rand() * NOTES[density].length)],
    }
  }

  // Uploaded photo: a plausible, varied result. This is where a real model would look.
  const roll = rand()
  if (roll < 0.07) {
    return {
      density: 'none',
      itemsVisibleEstimate: 0,
      types: [],
      hazards: [],
      usable: false,
      confidence: 'low',
      note: 'Too far away to count litter. Try again from a few steps closer.',
    }
  }
  const density: Density = roll < 0.12 ? 'none' : roll < 0.4 ? 'light' : roll < 0.78 ? 'medium' : 'heavy'
  const start = Math.floor(rand() * GENERIC_TYPES.length)
  const typeCount = density === 'none' ? 0 : density === 'light' ? 2 : 3
  const types = Array.from({ length: typeCount }, (_, i) => GENERIC_TYPES[(start + i * 3) % GENERIC_TYPES.length])
  const hazards: string[] = []
  if (density === 'heavy' && rand() < 0.5) hazards.push(HAZARDS.glass)
  if (density !== 'none' && rand() < 0.08) hazards.push(HAZARDS.heavy)
  const confidence: Confidence = rand() < 0.6 ? 'high' : 'medium'
  return {
    density,
    itemsVisibleEstimate: between(rand, ITEM_RANGE[density]),
    types,
    hazards,
    usable: true,
    confidence,
    note: NOTES[density][Math.floor(rand() * NOTES[density].length)],
  }
}

function summarise(photos: PhotoAnalysis[]): Analysis {
  const usable = photos.filter((p) => p.usable)
  const avg = usable.length
    ? usable.reduce((sum, p) => sum + DENSITY_ORDER.indexOf(p.density), 0) / usable.length
    : 0
  const overallDensity = DENSITY_ORDER[Math.min(3, Math.round(avg + 0.001))]

  const counts = new Map<string, number>()
  for (const p of usable) for (const t of p.types) counts.set(t, (counts.get(t) ?? 0) + 1)
  const dominantTypes = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([type]) => type)

  const hazards = [...new Set(usable.flatMap((p) => p.hazards))]
  return { photos, overallDensity, dominantTypes, hazards }
}

/** Synchronous mock, used to build the seed data. */
export function analyzePhotosSync(photos: { src: string }[]): Analysis {
  return summarise(photos.map((p) => analyzeOne(p.src)))
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * The one analysis function. stretchLengthM is passed through for a real
 * provider (it helps a model judge scale); the mock does not need it.
 */
export async function analyzePhotos(
  photos: { src: string }[],
  _stretchLengthM: number,
  onProgress?: (done: number) => void,
): Promise<Analysis> {
  const results: PhotoAnalysis[] = []
  for (const photo of photos) {
    await wait(650)
    results.push(analyzeOne(photo.src))
    onProgress?.(results.length)
  }
  await wait(400)
  return summarise(results)
}
