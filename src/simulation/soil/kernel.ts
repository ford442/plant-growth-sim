/**
 * The soil step, and the seam a second backend plugs into. A kernel turns one
 * slice state into the next; `jsSoilKernel` is the reference implementation that
 * any other (WASM, WebGPU) has to agree with.
 */

import { clamp01 } from '../color'
import { CELL_H, SOIL_CELLS, SOIL_COLS } from './grid'
import { react } from './minerals'
import { indexNodules, pruneNodules } from './nodules'
import { SOIL_PROFILES, type SoilProfileId } from './profiles'
import { deepenRoots, rootFieldInto, rootSystem, type RootFieldBuffers } from './roots'
import { scratch } from './scratch'
import { conc } from './solution'
import type { SoilPlant, SoilState, SoilWeather } from './state'
import { CELL_MM, drain, evaporate, infiltrate, openPores, redistribute, takeUp } from './water'
import type { SoilWork } from './work'

const MAX_SUBSTEP = 0.1 // days
export const CA_NEED = 0.3 // root-zone calcium concentration for full nutrition

/** What a slice is stepped against. */
export interface SoilInputs {
  profile: SoilProfileId
  weather: SoilWeather
  plant: SoilPlant
}

export interface SoilKernel {
  readonly id: string
  /** The state `days` later. Pure: `state` is never written, and the result owns its arrays. */
  step(state: SoilState, inputs: SoilInputs, days: number): SoilState
}

export const jsSoilKernel: SoilKernel = {
  id: 'js',
  step: (state, { profile, weather, plant }, days) => stepSoil(state, profile, weather, plant, days),
}

export function stepSoil(
  state: SoilState,
  profileId: SoilProfileId,
  weather: SoilWeather,
  plant: SoilPlant,
  days: number,
): SoilState {
  if (days <= 0) return state
  const p = SOIL_PROFILES[profileId]
  const root = rootSystem(plant.species)
  const poreMM = p.porosity * CELL_MM // mm of water in a full cell

  // The state we return owns these arrays; the one we were given is never written.
  const w: SoilWork = {
    water: state.water.slice(),
    silica: state.silica.slice(),
    calcium: state.calcium.slice(),
    exchange: state.exchange.slice(),
    cementSi: state.cementSilica.slice(),
    cementCa: state.cementCalcite.slice(),
    cellUptake: new Float64Array(SOIL_CELLS),
    // roots: read from the incoming state until the first substep has written our own
    roots: state.roots,
    nodules: state.nodules,
    ownsNodules: false,
    rng: state.rng,
    nextId: state.nextId,
    temperature: state.temperature,
    sumDemand: 0,
    sumUptake: 0,
    sumEvap: 0,
    sumDrain: 0,
    leachedSilica: state.leachedSilica,
    leachedCalcium: state.leachedCalcium,
    canopy: 1,
    supply: state.supply,
  }
  const field: RootFieldBuffers = {
    roots: new Float64Array(SOIL_CELLS),
    fronts: new Float64Array(SOIL_COLS),
    reach: new Float64Array(SOIL_COLS),
    blockedAt: state.blockedAt,
    reachChanged: false,
  }
  let reach: Float64Array = state.rootReach
  let fieldWritten = false
  let rootDepth = state.rootDepth
  indexNodules(w)

  const steps = Math.max(1, Math.ceil(days / MAX_SUBSTEP))
  const dt = days / steps

  for (let s = 0; s < steps; s++) {
    // soil temperature lags the air by ~2 days
    w.temperature += (weather.temperature - w.temperature) * (1 - Math.exp(-dt / 2))
    const vpd = clamp01((w.temperature + 5) / 30) * (0.35 + 0.65 * (1 - weather.humidity)) * (1 + 0.05 * weather.wind)

    // water
    openPores(w)
    infiltrate(w, weather.precipitation, poreMM, dt)
    evaporate(w, vpd, poreMM, dt)
    drain(w, p, poreMM, dt)
    redistribute(w, dt)
    takeUp(w, p, root, rootDepth, weather, plant, vpd, poreMM, dt)

    // chemistry, cement and nodules
    react(w, p, plant, dt, state.t + (s + 1) * dt)
    pruneNodules(w)

    // roots
    rootDepth = deepenRoots(root, rootDepth, plant.growth, dt)
    rootFieldInto(field, root, rootDepth, w.cementSi, w.cementCa, reach)
    fieldWritten = true
    w.roots = field.roots
    reach = field.reach
  }

  // The loop's last root field was computed against the reach the roots had *before* it;
  // when that moved, the field the plant sees afterwards is one more pass on the new reach.
  // (When it did not, a second pass would return exactly the same numbers.)
  if (fieldWritten && field.reachChanged) rootFieldInto(field, root, rootDepth, w.cementSi, w.cementCa, reach)
  // the plant cannot pull a taproot past a hardpan: the front waits on top of it
  if (field.blockedAt !== null) rootDepth = Math.min(rootDepth, field.blockedAt + CELL_H * 0.5)

  // root-weighted calcium and pCO₂ for the plant / UI
  const { pco2 } = scratch
  const { water, calcium, cellUptake } = w
  let rSum = 0
  let caSum = 0
  let pSum = 0
  for (let i = 0; i < SOIL_CELLS; i++) {
    const R = field.roots[i]
    if (R <= 0) continue
    rSum += R
    caSum += R * conc(calcium[i], water[i])
    pSum += R * pco2[i]
  }
  const nutrient = rSum > 0 ? clamp01(caSum / rSum / CA_NEED) : 0

  for (let i = 0; i < SOIL_CELLS; i++) cellUptake[i] /= days

  return {
    t: state.t + days,
    temperature: w.temperature,
    water,
    silica: w.silica,
    calcium,
    exchange: w.exchange,
    cementSilica: w.cementSi,
    cementCalcite: w.cementCa,
    roots: field.roots,
    rootFront: field.fronts,
    rootReach: field.reach,
    rootDepth,
    blockedAt: field.blockedAt,
    nodules: w.nodules,
    nextId: w.nextId,
    rng: w.rng,
    demand: w.sumDemand / days / w.canopy,
    uptake: w.sumUptake / days / w.canopy,
    uptakeField: cellUptake,
    evaporation: w.sumEvap / days / SOIL_COLS,
    drainage: w.sumDrain / days / SOIL_COLS,
    supply: w.supply,
    nutrient,
    pco2: rSum > 0 ? pSum / rSum : 1,
    leachedSilica: w.leachedSilica,
    leachedCalcium: w.leachedCalcium,
  }
}
