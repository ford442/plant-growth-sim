/**
 * What a soil slice is made of: the state, what the step reads from the weather
 * and the plant, and how a new slice is filled.
 */

import type { SpeciesId } from '../species'
import { cellIndex, SOIL_CELLS, SOIL_COLS, SOIL_ROWS } from './grid'
import { calciteSolubility, silicaSolubility } from './solution'
import { SOIL_PROFILES, type SoilMineral, type SoilProfileId } from './profiles'
import { rootField, rootSystem, SEEDLING_ROOT_DEPTH } from './roots'

export interface SoilNodule {
  id: number
  col: number
  row: number
  mineral: SoilMineral
  radius: number // mm
  bornAt: number // soil age (days)
  /** Nucleated on a root (root-channel geode / rhizolith) rather than in open soil. */
  rooted: boolean
  /** Deterministic offsets inside the cell (−0.5…0.5) for drawing. */
  jx: number
  jz: number
}

export interface SoilState {
  t: number // days
  temperature: number // °C (lags the air)
  // The fields are Float64Arrays (SOIL_CELLS per cell field, SOIL_COLS per column field),
  // row-major (`cellIndex`). A state is a value: `stepSoil` allocates the arrays of the state it
  // returns and never writes into the ones it was given.
  /** Water as a fraction of the cell's original pore space (≤ 1 − cement). */
  water: Float64Array
  silica: Float64Array // dissolved silica amount (concentration × water)
  calcium: Float64Array // dissolved calcium carbonate amount
  exchange: Float64Array // exchangeable calcium on clay / humus
  cementSilica: Float64Array // pore fraction filled by silica cement
  cementCalcite: Float64Array // pore fraction filled by calcite cement
  roots: Float64Array // root density 0–1
  rootFront: Float64Array // per column: depth (m) the roots reach now
  rootReach: Float64Array // per column: deepest the roots have ever reached (hardpans below it no longer stop them)
  rootDepth: number // m, where the deepest roots would be if nothing stopped them
  /** Depth (m) where a hardpan stops the main root, or null. */
  blockedAt: number | null
  nodules: SoilNodule[]
  nextId: number
  rng: number
  // last-step diagnostics, mm/day per m² of ground
  demand: number // transpiration demand under the canopy
  uptake: number // root water uptake under the canopy
  /**
   * Per cell: water the roots drew from it over the last step, mm/day over the
   * cell's own footprint. The sink map of the root zone — it sums to
   * `uptake` × the canopy width in columns, and it is what the Roots view's
   * water flow animates (a particle leaves each cell in proportion to it).
   */
  uptakeField: Float64Array
  evaporation: number // bare-surface evaporation, slice mean
  drainage: number // deep drainage out of the slice, slice mean
  supply: number // 0–1 water uptake ÷ demand
  nutrient: number // 0–1 calcium availability
  pco2: number // root-weighted relative pCO₂
  leachedSilica: number // cumulative amount drained out of the slice
  leachedCalcium: number
}

export interface SoilWeather {
  temperature: number
  humidity: number
  light: number
  precipitation: number // mm/h
  wind: number
}

export interface SoilPlant {
  species: SpeciesId
  /** Relative plant size (biomass); scales transpiration demand. */
  biomass: number
  /** Weather-driven relative growth rate 0–1; drives root extension. */
  growth: number
  /** Respiration activity 0–1 (warmth × turgor); drives rhizosphere CO₂. */
  activity: number
  /**
   * What its leaves let out, 0 to about 1 (`transpiration` in `physiology.ts`): stomata × the pull
   * of the air × working leaf area. The only thing the soil knows of the leaves.
   */
  transpiration: number
}

export function createSoilState(
  profileId: SoilProfileId,
  species: SpeciesId,
  seed = 2024,
  temperature = 18,
): SoilState {
  const p = SOIL_PROFILES[profileId]
  const water = new Float64Array(SOIL_CELLS)
  const silica = new Float64Array(SOIL_CELLS)
  const calcium = new Float64Array(SOIL_CELLS)
  const exchange = new Float64Array(SOIL_CELLS)
  for (let row = 0; row < SOIL_ROWS; row++) {
    // moister with depth: a soil a few days after rain
    const w = Math.min(0.95, p.fieldCapacity + 0.08 + 0.12 * (row / SOIL_ROWS))
    const ceqCa = calciteSolubility(temperature, 1)
    for (let col = 0; col < SOIL_COLS; col++) {
      const i = cellIndex(col, row)
      water[i] = w
      silica[i] = p.silica0 * silicaSolubility(temperature) * w
      calcium[i] = p.calcium0 * ceqCa * w
      exchange[i] = p.calcium0 * ceqCa * p.fieldCapacity * p.exchange
    }
  }
  const cementSilica = new Float64Array(SOIL_CELLS)
  const cementCalcite = new Float64Array(SOIL_CELLS)
  const root = rootSystem(species)
  const field = rootField(root, SEEDLING_ROOT_DEPTH, cementSilica, cementCalcite)
  return {
    t: 0,
    temperature,
    water,
    silica,
    calcium,
    exchange,
    cementSilica,
    cementCalcite,
    roots: field.roots,
    rootFront: field.fronts,
    rootReach: field.reach,
    rootDepth: SEEDLING_ROOT_DEPTH,
    blockedAt: field.blockedAt,
    nodules: [],
    nextId: 0,
    rng: seed >>> 0,
    demand: 0,
    uptake: 0,
    uptakeField: new Float64Array(SOIL_CELLS),
    evaporation: 0,
    drainage: 0,
    supply: 1,
    nutrient: 1,
    pco2: 1,
    leachedSilica: 0,
    leachedCalcium: 0,
  }
}
