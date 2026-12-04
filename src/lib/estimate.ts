import type { Calibration, Density, Estimate, Range } from './types'

/*
 * Cleanup estimate: one pure function, no hidden state.
 *
 * EVERY CONSTANT BELOW IS AN UNCALIBRATED PLACEHOLDER.
 * They are sensible starting guesses, not measured values. The only one that
 * learns today is bags-per-person-hour (see updateCalibration). The UI says
 * "Early estimate, improves with every logged cleanup" wherever these appear.
 */

/** Placeholder. How far up the beach litter usually reaches, in metres. Editable per spot. */
export const DEFAULT_WIDTH_M = 10

/** Placeholder. Length of one cleanup session, in hours. */
export const DEFAULT_SESSION_HOURS = 2

/** Placeholder. Full rubbish bags expected per 100 m² of beach, by litter level. */
export const BAGS_PER_100_M2: Record<Density, number> = {
  none: 0.05,
  light: 0.4,
  medium: 1.2,
  heavy: 3,
}

/** Placeholder starting pace. Bags one person fills in an hour. Updated by logged cleanups. */
export const DEFAULT_BAGS_PER_PERSON_HOUR = 1.5

/** Placeholder. The range is the middle guess times these two factors. */
export const RANGE_LOW_FACTOR = 0.75
export const RANGE_HIGH_FACTOR = 1.35

/** Placeholder. Never suggest going alone. */
export const MIN_PEOPLE = 2

/** Placeholder. How many logged cleanups the starting pace is "worth" in the running average. */
export const PRIOR_WEIGHT = 2

/**
 * Placeholder. A logged pace outside this band (bags per person per hour) is
 * treated as a typing slip and pulled back to the nearest edge, so one odd
 * entry cannot swing every later estimate.
 */
export const PLAUSIBLE_PACE = { min: 0.3, max: 5 }

export interface EstimateInput {
  lengthM: number
  density: Density
  widthM?: number
  sessionHours?: number
  bagsPerPersonHour?: number
}

const roundHalf = (n: number) => Math.round(n * 2) / 2

/**
 * area = length x width
 *   -> bags = area x density factor
 *   -> person-hours = bags / bags per person per hour
 *   -> people = person-hours / session length
 * Always returns ranges, never a single number.
 */
export function estimateCleanup(input: EstimateInput): Estimate {
  const widthM = input.widthM ?? DEFAULT_WIDTH_M
  const sessionHours = input.sessionHours ?? DEFAULT_SESSION_HOURS
  const bagsPerPersonHour = input.bagsPerPersonHour ?? DEFAULT_BAGS_PER_PERSON_HOUR
  const bagsPer100M2 = BAGS_PER_100_M2[input.density]

  const areaM2 = input.lengthM * widthM
  const bagsMid = (areaM2 / 100) * bagsPer100M2

  const bagsLow = Math.max(1, Math.round(bagsMid * RANGE_LOW_FACTOR))
  const bags: Range = {
    low: bagsLow,
    high: Math.max(bagsLow + 1, Math.ceil(bagsMid * RANGE_HIGH_FACTOR)),
  }

  const personHours: Range = {
    low: bags.low / bagsPerPersonHour,
    high: bags.high / bagsPerPersonHour,
  }

  const peopleLow = Math.max(MIN_PEOPLE, Math.ceil(personHours.low / sessionHours))
  const people: Range = {
    low: peopleLow,
    high: Math.max(peopleLow + 1, Math.ceil(personHours.high / sessionHours)),
  }

  // Time on the beach if a middling number of people turn up.
  const peopleMid = (people.low + people.high) / 2
  const hoursLow = Math.max(1, roundHalf(personHours.low / peopleMid))
  const hours: Range = {
    low: hoursLow,
    high: Math.max(hoursLow + 0.5, roundHalf(personHours.high / peopleMid)),
  }

  return {
    areaM2,
    bags,
    personHours: { low: Math.round(personHours.low), high: Math.round(personHours.high) },
    people,
    hours,
    inputs: {
      lengthM: input.lengthM,
      widthM,
      density: input.density,
      bagsPer100M2,
      bagsPerPersonHour,
      sessionHours,
    },
  }
}

export const INITIAL_CALIBRATION: Calibration = {
  bagsPerPersonHour: DEFAULT_BAGS_PER_PERSON_HOUR,
  samples: 0,
}

/** Fold one logged cleanup into the running average of bags per person per hour. */
export function updateCalibration(
  cal: Calibration,
  actual: { people: number; hours: number; bags: number },
): Calibration {
  const personHours = actual.people * actual.hours
  if (personHours <= 0 || actual.bags <= 0) return cal
  const observed = Math.min(PLAUSIBLE_PACE.max, Math.max(PLAUSIBLE_PACE.min, actual.bags / personHours))
  const weight = PRIOR_WEIGHT + cal.samples
  return {
    bagsPerPersonHour: (cal.bagsPerPersonHour * weight + observed) / (weight + 1),
    samples: cal.samples + 1,
  }
}

/** Where the actual number of bags landed against the estimated range. */
export function compareToEstimate(estimate: Estimate, actualBags: number): 'under' | 'inside' | 'over' {
  if (actualBags < estimate.bags.low) return 'under'
  if (actualBags > estimate.bags.high) return 'over'
  return 'inside'
}
