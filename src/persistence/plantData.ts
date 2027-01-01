/**
 * The plant section's data, without the store (pure: the sim worker writes it too): the bed,
 * the focused plant, the clock's step count and part-step, the input journal and the day history — everything in `simStore` that
 * is state rather than an action. Derived geometry (instance matrices,
 * `MorphedPlant`) is never stored: the views rebuild it from this.
 *
 * The focused plant's `tissue` and `soil` are the same objects as its slot's in the
 * bed (`stepGarden` keeps them so), so they are written once, as `"focus"`, and the
 * shared object is restored on load.
 */
import {
  either,
  int,
  literal,
  num,
  obj,
  range,
  arr,
  defaulted,
  nullable,
  SnapshotError,
  type Guard,
} from './guard'
import {
  climateState,
  dayTally,
  ecosystemState,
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
  type SavedEcosystem,
  type SavedIndividual,
} from './schemas'
import type { PlantRun } from '../stores/simStore'
import { STEPS_PER_DAY, stepSession, type PlantSession } from '../simulation/plantSession'
import { MANUAL_CLIMATE } from '../simulation/climate'
import { IN_LEAF } from '../simulation/phenology'
import { phenotypeOf } from '../simulation/phenotype'
import { stageOf } from '../simulation/LSystemMorph'
import { createSoilState, type SoilProfileId, type SoilState } from '../simulation/SoilField'
import { POPULATION_CAP } from '../simulation/ecosystem/population'
import type { TissueState } from '../simulation/TissueGrowth'
import type { Individual } from '../simulation/plot'

/** The session, as a snapshot holds it. */
export type PlantData = Omit<PlantRun, 'tissue' | 'soil' | 'plot' | 'ecosystem'> & {
  plot: SavedIndividual[]
  ecosystem: SavedEcosystem | null
  tissue: TissueState | 'focus'
  soil: SoilState | 'focus'
}

/** Most individuals a bed may hold. */
const MAX_PLOT = POPULATION_CAP

const plantData = obj<PlantData>({
  species: speciesId,
  plot: arr(individual, MAX_PLOT),
  focusId: individualId,
  time: num,
  clockAccumulator: range(0, 1),
  steps: int(0, Number.MAX_SAFE_INTEGER),
  journal,
  history,
  today: dayTally,
  weather,
  // absent in a save from before the seasons: weather set by hand, every plant in leaf
  climate: defaulted(climateState, MANUAL_CLIMATE),
  phenology: defaulted(phenologyState, IN_LEAF),
  age: num,
  height: num,
  biomass: num,
  waterStatus: num,
  nutrientStatus: num,
  stomata: range(0, 1),
  growthRate: num,
  lsystemProgress: range(0, 1000),
  lsystemIterations: int(0, 1000),
  soilProfile: soilProfileId,
  tissue: either(literal('focus'), tissueState) as Guard<TissueState | 'focus'>,
  soil: either(literal('focus'), soilState) as Guard<SoilState | 'focus'>,
  // absent in a save from before it, or a bed without one
  ecosystem: defaulted(nullable(ecosystemState), null),
})

/** The slice `createSoilState` makes for this plant, if that is what it still has. */
function freshSlice(p: Individual, profile: SoilProfileId, rng: number): SoilState | null {
  if (p.soil.t !== 0) return null
  const fresh = createSoilState(profile, phenotypeOf(p).roots, rng)
  return p.soil.rootDepth === fresh.rootDepth && p.soil.water.every((w, i) => w === fresh.water[i]) ? fresh : null
}

const saveIndividual = (p: Individual, profile: SoilProfileId): SavedIndividual =>
  p.eco && freshSlice(p, profile, p.soil.rng) ? { ...p, soil: { fresh: p.soil.rng } } : p

/** A session as the section stores it. */
export function capturePlant(s: PlantRun): PlantData {
  const focus = s.plot.find((p) => p.id === s.focusId)
  const { ecosystem } = s
  return {
    ...s,
    plot: s.plot.map((p) => saveIndividual(p, s.soilProfile)),
    ecosystem: ecosystem && { ...ecosystem, fields: { water: ecosystem.fields.water, solute: ecosystem.fields.solute } },
    tissue: focus && s.tissue === focus.tissue ? 'focus' : s.tissue,
    soil: focus && s.soil === focus.soil ? 'focus' : s.soil,
  }
}

/** Shape-checked data → the state to put in the store, or a readable reason it cannot run. */
export function preparePlant(raw: unknown): PlantRun {
  const d = plantData(raw, 'plant')

  if (d.plot.length === 0) throw new SnapshotError('plant.plot: the bed is empty')
  const ids = new Set(d.plot.map((p) => p.id))
  if (ids.size !== d.plot.length) throw new SnapshotError('plant.plot: two plants share an id')
  const plot: Individual[] = d.plot.map((p) => ('fresh' in p.soil ? { ...p, soil: createSoilState(d.soilProfile, phenotypeOf(p).roots, p.soil.fresh) } : { ...p, soil: p.soil }))
  if (plot.some((p) => Boolean(p.eco) !== Boolean(d.ecosystem))) throw new SnapshotError('plant.plot: some plants are in the ecosystem and some are not')
  const focus: Individual | undefined = plot.find((p) => p.id === d.focusId)
  if (!focus) throw new SnapshotError(`plant.focusId: "${d.focusId}" is not in the bed`)
  if (d.clockAccumulator >= 1) throw new SnapshotError('plant.clockAccumulator: expected less than one step')
  if (d.lsystemIterations !== stageOf(d.lsystemProgress)) throw new SnapshotError('plant.lsystemIterations: does not match lsystemProgress')
  const last = d.journal.events[d.journal.events.length - 1]
  if (last && last.step > d.steps) throw new SnapshotError('plant.journal: an input is stamped after the last step')
  for (const h of d.history) {
    if (h.day * STEPS_PER_DAY > d.steps) throw new SnapshotError('plant.history: a day after the last step')
  }
  // (it may be fewer: a day that was under way in a save from before the tally starts at the load)
  if (d.today.steps > d.steps % STEPS_PER_DAY || d.today.plantSteps > d.today.steps) throw new SnapshotError('plant.today: more steps than the day has had')

  const eco = d.ecosystem
  const state = {
    ...d,
    plot,
    ecosystem: eco && { ...eco, fields: { ...eco.fields, uptake: new Float32Array(eco.fields.water.length) } },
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
    for (const v of [p.height, p.biomass, p.waterStatus, p.nutrientStatus, p.stomata, p.lsystemProgress, p.soil.supply, p.tissue.t]) {
      if (!Number.isFinite(v)) throw new SnapshotError(`plant: plant ${p.id} does not stay finite when stepped`)
    }
  }
  return state
}
