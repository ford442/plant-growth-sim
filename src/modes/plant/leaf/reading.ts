/** What the leaf view shows of the focused plant: live, or in a time-lapse the middle of its day. */
import { timeLapse } from '../../../rendering/sky'
import { leafArea } from '../../../simulation/phenology'
import { growthFactors, leafState, settledStomata, type LeafState, type PhysiologyWeather } from '../../../simulation/physiology'
import { focusPhenotype } from '../../../simulation/plot'
import { readoutWeather } from '../../../stores/dayWeather'
import type { SimState } from '../../../stores/simStore'
import { lightShare } from '../../../explain/plantNow'

export interface LeafReading extends LeafState {
  /** How far the stomata are open, 0–1. */
  stomata: number
  /** Photosynthesis against the best this leaf could do, 0–1. */
  fixing: number
  /** Share of that the shut stomata leave (`GrowthFactors.stomatal`). */
  carbon: number
  /** Light on the leaf, 0–1. */
  light: number
  /** Working leaf area, 0–1: nothing happens on a bare tree. */
  leaves: number
  /** The day goes by too fast to follow, so this is its noon. */
  midday: boolean
}

type LeafPlant = Pick<SimState, 'species' | 'climate' | 'weather' | 'waterStatus' | 'stomata' | 'phenology' | 'plot' | 'focusId'>

function readAt(s: LeafPlant, weather: PhysiologyWeather, stomata: number): Omit<LeafReading, 'leaves' | 'midday'> {
  const p = focusPhenotype(s).physiology
  const f = growthFactors(p, weather, s.waterStatus, 1, undefined, stomata)
  return { ...leafState(p, weather, s.waterStatus, stomata), stomata, fixing: f.temperature * f.light * f.stomatal, carbon: f.stomatal, light: weather.light }
}

/**
 * At a day a second or two the stomata open and shut faster than the eye can read. As the sky does
 * (`timeLapse`), the reading then settles on noon; slow the clock and the day comes back.
 */
export function leafReading(s: LeafPlant, speed: number): LeafReading {
  const share = lightShare(s)
  const shaded = (w: PhysiologyWeather) => (share < 1 ? { ...w, light: w.light * share } : w)
  const leaves = leafArea(s.phenology)
  const lapse = s.climate.manual ? 0 : timeLapse(speed)
  const noon = lapse > 0 ? shaded(readoutWeather(s)) : null
  const settled = noon ? readAt(s, noon, settledStomata(focusPhenotype(s).physiology, noon, s.waterStatus)) : null
  if (settled && lapse === 1) return { ...settled, leaves, midday: true }
  const live = readAt(s, shaded(s.weather), s.stomata)
  if (!settled) return { ...live, leaves, midday: false }
  const out = { ...live, leaves, midday: lapse > 0.5 }
  for (const k of Object.keys(live) as (keyof typeof live)[]) out[k] = live[k] + (settled[k] - live[k]) * lapse
  return out
}
