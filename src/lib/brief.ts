import { HAZARDS } from './analyze'
import { fmtRange } from './format'
import type { Analysis, Estimate } from './types'

/** What to bring, from what the photos showed. */
export function gearList(analysis: Analysis, estimate: Estimate): string[] {
  const types = analysis.dominantTypes.join(' ').toLowerCase()
  const gear = [
    'Gloves for everyone',
    `${fmtRange(estimate.bags)} strong bags`,
    'Litter grabbers, if you have them',
    'Closed shoes',
    'Water, hat and sunscreen',
  ]
  if (analysis.hazards.includes(HAZARDS.glass)) gear.push('A bucket with a lid for glass')
  if (types.includes('net') || types.includes('rope')) gear.push('Scissors or a knife for nets')
  if (analysis.hazards.includes(HAZARDS.heavy)) gear.push('A pickup or cart for heavy items')
  gear.push('A small first-aid kit')
  return gear
}

export const SAFETY_RULE =
  'Do not touch needles, medical waste or chemical containers. Leave them where they are and tell the local authorities.'

/** Plain-language steps behind the numbers, for "How we estimated this". */
export function estimateSteps(e: Estimate): { label: string; detail: string }[] {
  const i = e.inputs
  const pace = i.bagsPerPersonHour.toFixed(1)
  return [
    {
      label: 'Area',
      detail: `${i.lengthM} m long × ${i.widthM} m wide = ${e.areaM2.toLocaleString('en-GB')} m²`,
    },
    {
      label: 'Bags',
      detail: `${i.density[0].toUpperCase()}${i.density.slice(1)} litter is about ${i.bagsPer100M2} bags per 100 m², so ${fmtRange(e.bags)} bags`,
    },
    {
      label: 'Work',
      detail: `One person fills about ${pace} bags an hour, so ${fmtRange(e.personHours)} hours of work in total`,
    },
    {
      label: 'People',
      detail: `Shared over a ${i.sessionHours}-hour session, that is ${fmtRange(e.people)} people`,
    },
  ]
}
