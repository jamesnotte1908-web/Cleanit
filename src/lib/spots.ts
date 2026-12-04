import { DENSITY_ORDER } from './analyze'
import { distanceKm, type LatLng } from './geo'
import type { City, Db, Spot } from './types'

/** Device further than this from the group's area: measure from the centre instead. */
const LOCAL_KM = 100

/** Where distances are measured from, and how to word them. */
export function distanceOrigin(db: Db, city: City): { from: LatLng; suffix: string; isDevice: boolean } {
  if (db.location && distanceKm(db.location, city) < LOCAL_KM) {
    return { from: db.location, suffix: 'away', isDevice: true }
  }
  return { from: city, suffix: 'from the centre', isDevice: false }
}

/** When the most recent picture of the spot was taken. */
export function lastPhotoAt(spot: Spot): string {
  return spot.photos.reduce((latest, p) => (p.takenAt > latest ? p.takenAt : latest), spot.photos[0]?.takenAt ?? spot.reportedAt)
}

/** Higher means more litter waiting. Cleaned spots count as none. */
export function trashScore(spot: Spot): number {
  if (spot.status === 'cleaned') return -1
  const items = spot.analysis.photos.reduce((sum, p) => sum + p.itemsVisibleEstimate, 0)
  return DENSITY_ORDER.indexOf(spot.analysis.overallDensity) * 1000 + items
}

export type SortBy = 'closest' | 'trash' | 'newest'

export function sortSpots(spots: Spot[], by: SortBy, from: LatLng): Spot[] {
  const list = [...spots]
  if (by === 'closest') list.sort((a, b) => distanceKm(from, a) - distanceKm(from, b))
  if (by === 'trash') list.sort((a, b) => trashScore(b) - trashScore(a))
  if (by === 'newest') list.sort((a, b) => lastPhotoAt(b).localeCompare(lastPhotoAt(a)))
  return list
}
