/**
 * The plant section: the bed, the focused plant, the clock's step count and
 * part-step, the input journal and the day history — everything in `simStore` that
 * is state rather than an action. Derived geometry (instance matrices,
 * `MorphedPlant`) is never stored: the views rebuild it from this.
 *
 * The focused plant's `tissue` and `soil` are the same objects as its slot's in the
 * bed (`stepGarden` keeps them so), so they are written once, as `"focus"`, and the
 * shared object is restored on load.
 */
import { encode } from '../codec'
import {
  either,
  int,
  literal,
  num,
  obj,
  range,
  arr,
  defaulted,
  SnapshotError,
  type Guard,
} from '../guard'
import {
  climateState,
  history,
  individual,
  individualId,
  journal,
  phenologyState,
  soilProfileId,
  soilState,
  speciesId,
  tissueState,
  weather,
} from '../schemas'
import type { SnapshotSection } from '../section'
import { snapshotOf, useSimStore, type SimState } from '../../stores/simStore'
import { STEPS_PER_DAY, stepSession, type PlantSession } from '../../simulation/plantSession'
import { MANUAL_CLIMATE } from '../../simulation/climate'
import { IN_LEAF } from '../../simulation/phenology'
import { stageOf } from '../../simulation/LSystemMorph'
import type { SoilState } from '../../simulation/SoilField'
import type { TissueState } from '../../simulation/TissueGrowth'
import type { Individual } from '../../simulation/plot'

/** The store's state fields (no actions), as a snapshot holds them. */
export type PlantData = Omit<
  SimState,
  'setSpecies' | 'setFocus' | 'replantFocus' | 'tick' | 'reset' | 'setWeather' | 'setClimate' | 'startSeasons' | 'setSoilProfile' | 'tissue' | 'soil'
> & {
  tissue: TissueState | 'focus'
  soil: SoilState | 'focus'
}

/** Most individuals a bed may hold (it has six slots). */
const MAX_PLOT = 32

const plantData = obj<PlantData>({
  species: speciesId,
  plot: arr(individual, MAX_PLOT),
  focusId: individualId,
  time: num,
  clockAccumulator: range(0, 1),
  steps: int(0, Number.MAX_SAFE_INTEGER),
  journal,
  history,
  weather,
  // absent in a save from before the seasons: weather set by hand, every plant in leaf
  climate: defaulted(climateState, MANUAL_CLIMATE),
  phenology: defaulted(phenologyState, IN_LEAF),
  age: num,
  height: num,
  biomass: num,
  waterStatus: num,
  nutrientStatus: num,
  growthRate: num,
  lsystemProgress: range(0, 1000),
  lsystemIterations: int(0, 1000),
  soilProfile: soilProfileId,
  tissue: either(literal('focus'), tissueState) as Guard<TissueState | 'focus'>,
  soil: either(literal('focus'), soilState) as Guard<SoilState | 'focus'>,
})

/** The live state as the section stores it. */
export function capturePlant(s: SimState = useSimStore.getState()): PlantData {
  const focus = s.plot.find((p) => p.id === s.focusId)
  return {
    ...snapshotOf(s),
    clockAccumulator: s.clockAccumulator,
    journal: s.journal,
    tissue: focus && s.tissue === focus.tissue ? 'focus' : s.tissue,
    soil: focus && s.soil === focus.soil ? 'focus' : s.soil,
  }
}

/** Shape-checked data → the state to put in the store, or a readable reason it cannot run. */
export function preparePlant(raw: unknown): PlantSession & Pick<SimState, 'clockAccumulator' | 'journal'> {
  const d = plantData(raw, 'plant')

  if (d.plot.length === 0) throw new SnapshotError('plant.plot: the bed is empty')
  const ids = new Set(d.plot.map((p) => p.id))
  if (ids.size !== d.plot.length) throw new SnapshotError('plant.plot: two plants share an id')
  const focus: Individual | undefined = d.plot.find((p) => p.id === d.focusId)
  if (!focus) throw new SnapshotError(`plant.focusId: "${d.focusId}" is not in the bed`)
  if (d.clockAccumulator >= 1) throw new SnapshotError('plant.clockAccumulator: expected less than one step')
  if (d.lsystemIterations !== stageOf(d.lsystemProgress)) throw new SnapshotError('plant.lsystemIterations: does not match lsystemProgress')
  const last = d.journal.events[d.journal.events.length - 1]
  if (last && last.step > d.steps) throw new SnapshotError('plant.journal: an input is stamped after the last step')
  for (const h of d.history) {
    if (h.day * STEPS_PER_DAY > d.steps) throw new SnapshotError('plant.history: a day after the last step')
  }

  const state = {
    ...d,
    tissue: d.tissue === 'focus' ? focus.tissue : d.tissue,
    soil: d.soil === 'focus' ? focus.soil : d.soil,
  }

  // the last check: the state has to run. One step on a copy (stepSession is pure),
  // and every plant must come out of it finite.
  let next: PlantSession
  try {
    next = stepSession(state)
  } catch (e) {
    throw new SnapshotError(`plant: the saved bed does not run (${e instanceof Error ? e.message : String(e)})`)
  }
  for (const p of next.plot) {
    for (const v of [p.height, p.biomass, p.waterStatus, p.nutrientStatus, p.lsystemProgress, p.soil.supply, p.tissue.t]) {
      if (!Number.isFinite(v)) throw new SnapshotError(`plant: plant ${p.id} does not stay finite when stepped`)
    }
  }
  return state
}

export const plantSection: SnapshotSection = {
  capture: () => encode(capturePlant()),
  prepare: (raw) => {
    const state = preparePlant(raw)
    return () => useSimStore.setState(state)
  },
}
