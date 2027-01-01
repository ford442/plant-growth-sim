/** The focused plant's limits and the "why" sentences for the state on the page. */
import { m } from '../i18n'
import { readoutWeather } from '../stores/dayWeather'
import { useSimStore, type SimState } from '../stores/simStore'
import { growthFactors, type GrowthFactors } from '../simulation/physiology'
import { focusPhenotype } from '../simulation/plot'
import { explainPlant } from './plant'

/** Share of the sky's light the neighbours let through to the focused plant (1 outside an ecosystem). */
export const lightShare = (s: Pick<SimState, 'plot' | 'focusId'>): number =>
  Math.round(100 * (s.plot.find((q) => q.id === s.focusId)?.eco?.lightMean ?? 1)) / 100

/** What the "Limiting" readout shows: live from the sliders, or the day's noon in a climate. */
export function plantFactors(s: SimState): GrowthFactors {
  const weather = readoutWeather(s)
  const share = lightShare(s)
  return growthFactors(focusPhenotype(s).physiology, share < 1 ? { ...weather, light: weather.light * share } : weather, s.waterStatus, s.nutrientStatus, s.phenology)
}

export function explainPlantNow(): string[] {
  const s = useSimStore.getState()
  return explainPlant({ ...s, physiology: focusPhenotype(s).physiology, share: lightShare(s), seasons: !s.climate.manual }, readoutWeather(s))
}

/** The screen reader's status line: the sentences and the key numbers. */
export function announcePlant(): string {
  const s = useSimStore.getState()
  const numbers = m.explain.plant.status(Math.floor(s.age), s.height.toFixed(2), Math.round(s.waterStatus * 100))
  return [...explainPlantNow(), numbers].join(' ')
}
