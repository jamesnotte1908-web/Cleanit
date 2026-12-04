import type { Density, Range, SpotStatus } from './types'

const LOCALE = 'en-GB'

export function timeAgo(iso: string): string {
  const diffMin = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin} min ago`
  const hours = Math.round(diffMin / 60)
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`
  const days = Math.round(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.round(days / 7)} weeks ago`
  return new Date(iso).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })
}

export const fmtWeekday = (iso: string) => new Date(iso).toLocaleDateString(LOCALE, { weekday: 'long' })
export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(LOCALE, { day: 'numeric' })
export const fmtMonth = (iso: string) => new Date(iso).toLocaleDateString(LOCALE, { month: 'short' })
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' })
export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' })
export const fmtDateLong = (iso: string) =>
  new Date(iso).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' })
export const fmtChatTime = (iso: string) => {
  const d = new Date(iso)
  const sameDay = d.toDateString() === new Date().toDateString()
  return sameDay ? fmtTime(iso) : d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short' })
}

const num = (n: number) => n.toLocaleString(LOCALE, { maximumFractionDigits: 1 })
export const fmtNum = num

/** "7–12", or "7" when both ends are the same. */
export function fmtRange(range: Range): string {
  return range.low === range.high ? num(range.low) : `${num(range.low)}–${num(range.high)}`
}

export function fmtDistance(km: number): string {
  if (km < 1) return `${Math.max(50, Math.round((km * 1000) / 50) * 50)} m`
  if (km < 10) return `${km.toFixed(1)} km`
  return `${Math.round(km)} km`
}

export const DENSITY_LABEL: Record<Density, string> = {
  none: 'No litter',
  light: 'Light litter',
  medium: 'Medium litter',
  heavy: 'Heavy litter',
}

export const STATUS_LABEL: Record<SpotStatus, string> = {
  needs_cleanup: 'Needs cleanup',
  scheduled: 'Scheduled',
  cleaned: 'Cleaned',
}

export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`
