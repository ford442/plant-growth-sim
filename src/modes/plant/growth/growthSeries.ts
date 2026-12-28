/** The focused plant's history as chart rows (pure; `GrowthPanel.tsx` draws them). */
import { LIMITING_FACTORS, type LimitingFactor } from '../../../simulation/physiology'
import { currentRun, type HistoryRecord } from '../../../simulation/plantSession'
import type { SpeciesId } from '../../../simulation/species'
import { niceTop, type Values } from '../../../components/charts/chartMath'

export const MEASURES = ['height', 'biomass', 'water', 'nutrition', 'growth'] as const
export type Measure = (typeof MEASURES)[number]

const READ: Record<Measure, (h: HistoryRecord) => number | null> = {
  height: (h) => h.height,
  biomass: (h) => h.biomass,
  water: (h) => h.waterStatus,
  nutrition: (h) => h.nutrientStatus,
  growth: (h) => h.growth,
}
/** Shares of 1 keep the whole scale: a dip to 90 % should not look like a drought. */
const WHOLE: readonly Measure[] = ['water', 'nutrition']

export interface MeasureSeries {
  id: Measure
  values: Values
  other: Values | undefined
  /** The top of the scale both lines are drawn on; the foot is 0. */
  top: number
}

export interface LimitLane {
  factor: LimitingFactor
  marks: boolean[]
  other: boolean[] | undefined
}

export interface GrowthSeries {
  days: number[]
  measures: MeasureSeries[]
  /** One lane per factor that ever limited growth in either run, in the fixed order of `LIMITING_FACTORS`. */
  limits: LimitLane[]
}

/** The days to chart for the plant in focus: none until it has a day of its own. */
export function chartedRun(history: readonly HistoryRecord[], focusId: string, species: SpeciesId): HistoryRecord[] {
  const run = currentRun(history)
  const last = run[run.length - 1]
  return last?.id === focusId && last.species === species ? run : []
}

/** For each day of `run`, the same plant's record in the other history; null where it was not there (it died, or that run is shorter). */
export function alongside(run: readonly HistoryRecord[], other: readonly HistoryRecord[]): (HistoryRecord | null)[] {
  const byDay = new Map(other.map((h) => [h.day, h]))
  return run.map((h) => {
    const o = byDay.get(h.day)
    return o && o.id === h.id ? o : null
  })
}

export function growthSeries(run: readonly HistoryRecord[], other?: readonly (HistoryRecord | null)[]): GrowthSeries {
  return {
    days: run.map((h) => h.day),
    measures: MEASURES.map((id) => {
      const values = run.map(READ[id])
      const beside = other?.map((h) => h && READ[id](h))
      return { id, values, other: beside, top: WHOLE.includes(id) ? 1 : niceTop(values, beside ?? []) }
    }),
    limits: LIMITING_FACTORS.map((factor) => ({
      factor,
      marks: run.map((h) => h.limiting === factor),
      other: other?.map((h) => h?.limiting === factor),
    })).filter((l) => l.marks.includes(true) || l.other?.includes(true)),
  }
}

/** The last day the other run still has this plant, or null if it never had. */
export function lastBeside(other: readonly (HistoryRecord | null)[]): number | null {
  return other.reduce<number | null>((day, h) => (h ? h.day : day), null)
}
