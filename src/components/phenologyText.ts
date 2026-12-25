import type { PhenologyEvent } from '../simulation/phenologyForecast'
import type { PhenologyState, PhenoStage } from '../simulation/phenology'

/** Names of the stages, as the panels say them. */
export const STAGE_LABEL: Record<PhenoStage, string> = {
  dormant: 'Dormant',
  budbreak: 'Buds opening',
  vegetative: 'In leaf',
  flowering: 'In flower',
  senescing: 'Leaves turning',
  dead: 'Dead',
}

export const STAGE_ICON: Record<PhenoStage, string> = {
  dormant: '💤',
  budbreak: '🌱',
  vegetative: '🍃',
  flowering: '🌼',
  senescing: '🍂',
  dead: '🥀',
}

/** What the plant will do, for "… in 12 days". */
function eventText(e: PhenologyEvent): string {
  switch (e.stage) {
    case 'budbreak':
      return 'buds open'
    case 'vegetative':
      return e.from === 'flowering' ? 'petals fall' : 'in full leaf'
    case 'flowering':
      return 'flowers'
    case 'senescing':
      return e.from === 'flowering' ? 'starts to wither' : 'leaves turn'
    case 'dormant':
      return 'bare for the winter'
    case 'dead':
      return 'dies'
  }
}

/** "leaves turn in about 3 weeks". */
export function forecastText(e: PhenologyEvent | null, p: PhenologyState): string {
  if (p.stage === 'dead') return 'finished: an annual. Replant it to grow another.'
  if (!e) return p.stage === 'dormant' ? 'waiting for a colder winter' : 'stays as it is all year'
  const d = Math.max(1, Math.round(e.inDays))
  const when = d < 14 ? `${d} day${d === 1 ? '' : 's'}` : d < 60 ? `${Math.round(d / 7)} weeks` : `${Math.round(d / 30.4)} months`
  return `${eventText(e)} in about ${when}`
}
