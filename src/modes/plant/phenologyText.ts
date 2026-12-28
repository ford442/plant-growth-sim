import type { PhenologyEvent } from '../../simulation/phenologyForecast'
import type { PhenologyState, PhenoStage } from '../../simulation/phenology'
import { m } from '../../i18n'

/** Names of the stages, as the panels say them. */
export const STAGE_LABEL: Record<PhenoStage, string> = m.season.stage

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
  const t = m.season.event
  switch (e.stage) {
    case 'budbreak':
      return t.budsOpen
    case 'vegetative':
      return e.from === 'flowering' ? t.petalsFall : t.fullLeaf
    case 'flowering':
      return t.flowers
    case 'senescing':
      return e.from === 'flowering' ? t.withers : t.leavesTurn
    case 'dormant':
      return t.bare
    case 'dead':
      return t.dies
  }
}

/** "leaves turn in about 3 weeks". */
export function forecastText(e: PhenologyEvent | null, p: PhenologyState): string {
  const t = m.season
  if (p.stage === 'dead') return t.finished
  if (!e) return p.stage === 'dormant' ? t.waiting : t.unchanging
  const d = Math.max(1, Math.round(e.inDays))
  const when = d < 14 ? t.days(d) : d < 60 ? t.weeks(Math.round(d / 7)) : t.months(Math.round(d / 30.4))
  return t.inAbout(eventText(e), when)
}
