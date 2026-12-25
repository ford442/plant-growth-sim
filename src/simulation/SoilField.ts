/**
 * Soil mineral field — pure state + step function (no Three.js), the soil-side
 * counterpart of CrystalGrowth.ts and the bridge between plant and gem modes.
 *
 * A vertical slice of soil under the plant, SOIL_COLS × SOIL_ROWS cells. Each
 * cell holds pore water and two dissolved minerals:
 *   - silica (SiO₂(aq)) — released by weathering silicate grains (volcanic ash,
 *     feldspar); solubility rises with temperature
 *   - calcium carbonate (Ca²⁺ + HCO₃⁻) — released by dissolving calcite;
 *     solubility *falls* with temperature and rises with the CO₂ pressure in the
 *     soil air, i.e. with root respiration
 *
 * Per step:
 *  1. Water: rain infiltrates the top, gravity drains water above field
 *     capacity downwards (carrying solutes: leaching), capillary diffusion
 *     evens it out (and lifts it towards a drying surface), the surface
 *     evaporates, and roots take up water to meet the plant's transpiration
 *     demand. Roots and evaporation take water but leave most solutes behind,
 *     so the rhizosphere concentrates minerals as it dries.
 *  2. Chemistry: undersaturated pore water (S = c / c_eq < 1) dissolves
 *     parent material and earlier cement; root exudates speed silicate
 *     weathering and root CO₂ raises calcite solubility. Calcium also swaps
 *     with a large exchangeable pool on clay and humus, which buffers it
 *     against leaching for weeks.
 *  3. Precipitation: supersaturated water (S > 1) cements pores (shrinking
 *     their water capacity; enough cement becomes a hardpan roots cannot
 *     cross) and nucleates nodules with the classical J ∝ exp(−B / ln²S) law
 *     used for crystals. Roots are the templates: nucleation is several times
 *     likelier where roots are dense, so nodules, rhizoliths and root-channel
 *     geodes form around the root system. Nodules grow with the same BCF law
 *     as the gem crystals.
 *  4. Roots: the root front deepens with the plant's growth rate, but stops at
 *     a hardpan; root density is derived from the front, the species' root
 *     architecture and the cement.
 *
 * Outputs to the plant: `supply` (water uptake ÷ demand), which drives
 * `waterStatus`, and `nutrient` (root-zone calcium vs need), which scales
 * growth. Mineral time is compressed the same way gem growth is: real
 * cementation and geode growth take centuries; here they take weeks so they
 * can be watched alongside the plant.
 */

import type { SpeciesId } from './species'
import { growthLaw, rand } from './CrystalGrowth'
import { clamp01, smoothstep } from './color'

// ---------------------------------------------------------------------------
// Grid
// ---------------------------------------------------------------------------

export const SOIL_COLS = 24
export const SOIL_ROWS = 16
export const SOIL_WIDTH = 4.8 // m
export const SOIL_DEPTH = 2.4 // m
export const CELL_W = SOIL_WIDTH / SOIL_COLS // 0.2 m
export const CELL_H = SOIL_DEPTH / SOIL_ROWS // 0.15 m
export const SOIL_CELLS = SOIL_COLS * SOIL_ROWS

export const cellIndex = (col: number, row: number) => row * SOIL_COLS + col
/** Horizontal cell centre, m (0 = under the stem). */
export const cellX = (col: number) => (col + 0.5) * CELL_W - SOIL_WIDTH / 2
/** Cell centre depth below the surface, m. */
export const cellZ = (row: number) => (row + 0.5) * CELL_H

// ---------------------------------------------------------------------------
// Soil profiles (the "geology" of plant mode)
// ---------------------------------------------------------------------------

export type SoilProfileId = 'loam' | 'volcanic' | 'limestone'
export type SoilMineral = 'silica' | 'calcite'

export interface SoilProfileDef {
  id: SoilProfileId
  name: string
  parent: string // parent material
  blurb: string // what to try
  porosity: number // pore fraction of the bulk soil
  fieldCapacity: number // relative saturation held against gravity
  conductivity: number // 1/day: drainage rate of water above field capacity
  /** Weatherable fraction in the topsoil (ash fall, limestone gravel). */
  surfaceParent: number
  /** Depth (m) where the weathering parent rock / saprolite begins. */
  parentTop: number
  silicaWeathering: number // dissolution rate constant, 1/day at 20 °C
  calciteWeathering: number
  silica0: number // initial pore-water concentration (relative to c_eq at 20 °C)
  calcium0: number
  /** Exchangeable Ca on clay + humus, in multiples of the solution store. */
  exchange: number
}

export const SOIL_PROFILES: Record<SoilProfileId, SoilProfileDef> = {
  loam: {
    id: 'loam',
    name: 'Meadow loam',
    parent: 'Weathered granite',
    blurb:
      'A deep, fertile loam over slowly weathering granite. Plenty of buffered calcium; minerals stay dissolved, so nodules are rare. The control case.',
    porosity: 0.45,
    fieldCapacity: 0.55,
    conductivity: 1.2,
    surfaceParent: 0.15,
    parentTop: 1.6,
    silicaWeathering: 0.04,
    calciteWeathering: 0.08,
    silica0: 0.5,
    calcium0: 0.6,
    exchange: 14,
  },
  volcanic: {
    id: 'volcanic',
    name: 'Volcanic ash',
    parent: 'Rhyolitic ash + glass',
    blurb:
      'Fresh glassy ash weathers fast and floods the pore water with silica. Let the plant dry the root zone between rains: silica precipitates around the roots as chert nodules and root-channel geodes, and cement builds a silcrete. Calcium is scarce, so heavy rain leaches it away.',
    porosity: 0.55,
    fieldCapacity: 0.6,
    conductivity: 2.4,
    surfaceParent: 0.85,
    parentTop: 0.6,
    silicaWeathering: 1.1,
    calciteWeathering: 0.05,
    silica0: 0.9,
    calcium0: 0.25,
    exchange: 4,
  },
  limestone: {
    id: 'limestone',
    name: 'Limestone rendzina',
    parent: 'Karst limestone',
    blurb:
      'Thin soil over limestone. Root CO₂ dissolves calcite in wet spells; when the plant dries the soil, it re-precipitates on the roots as rhizoliths and, cycle by cycle, as a calcrete hardpan that stops the taproot. Warm, dry weather speeds it up.',
    porosity: 0.42,
    fieldCapacity: 0.5,
    conductivity: 2.0,
    surfaceParent: 0.5,
    parentTop: 0.9,
    silicaWeathering: 0.015,
    calciteWeathering: 0.9,
    silica0: 0.3,
    calcium0: 0.95,
    exchange: 6,
  },
}

export const SOIL_PROFILE_IDS = Object.keys(SOIL_PROFILES) as SoilProfileId[]

/** Weatherable parent fraction (0–1) at a depth (m). */
export function parentFraction(p: SoilProfileDef, z: number): number {
  return p.surfaceParent + (1 - p.surfaceParent) * smoothstep(p.parentTop - 0.2, p.parentTop + 0.4, z)
}

// ---------------------------------------------------------------------------
// Root architecture per species
// ---------------------------------------------------------------------------

export type RootKind = 'taproot' | 'fibrous' | 'rhizome'

export interface RootSystemDef {
  kind: RootKind
  maxDepth: number // m
  /** Lateral half-width of the root zone as a fraction of its depth. */
  spread: number
  /** e-folding depth of root density as a fraction of the front depth. */
  concentration: number
  note: string
}

export const SPECIES_ROOTS: Record<SpeciesId, RootSystemDef> = {
  sunflower: {
    kind: 'taproot',
    maxDepth: 2.0,
    spread: 0.55,
    concentration: 0.45,
    note: 'Sunflower drives a taproot down to 2 m and more, so it can mine deep water — unless a hardpan stops it.',
  },
  oak: {
    kind: 'taproot',
    maxDepth: 2.3,
    spread: 1.0,
    concentration: 0.4,
    note: 'Oak seedlings put a deep taproot down first, then a wide sinker-and-lateral system.',
  },
  rose: {
    kind: 'fibrous',
    maxDepth: 1.3,
    spread: 0.8,
    concentration: 0.5,
    note: 'Roses root moderately deep with a fibrous mass in the top half-metre.',
  },
  fern: {
    kind: 'rhizome',
    maxDepth: 0.55,
    spread: 2.4,
    concentration: 0.6,
    note: 'Ferns spread rhizomes and fine roots through the topsoil; they live off shallow water.',
  },
  bamboo: {
    kind: 'rhizome',
    maxDepth: 0.9,
    spread: 2.2,
    concentration: 0.45,
    note: 'Bamboo runs a dense rhizome mat sideways through the top metre.',
  },
  ivy: {
    kind: 'fibrous',
    maxDepth: 0.7,
    spread: 1.4,
    concentration: 0.55,
    note: 'Ivy roots are shallow and fibrous, mostly in the upper half-metre.',
  },
}

export function rootSystem(id: SpeciesId | string): RootSystemDef {
  return SPECIES_ROOTS[id as SpeciesId] ?? SPECIES_ROOTS.sunflower
}

// ---------------------------------------------------------------------------
// Chemistry
// ---------------------------------------------------------------------------

/** Amorphous-silica solubility relative to 20 °C (rises ~2× by 47 °C). */
export function silicaSolubility(tC: number): number {
  return Math.exp(0.026 * (tC - 20))
}

/**
 * Calcite solubility relative to 20 °C and background soil air: c_eq ∝ pCO₂^⅓
 * (carbonic-acid equilibrium) and is retrograde in temperature.
 */
export function calciteSolubility(tC: number, pco2: number): number {
  return Math.cbrt(Math.max(0.05, pco2)) * Math.exp(-0.012 * (tC - 20))
}

/** Soil pCO₂ relative to root-free soil air: root (and microbial) respiration. */
export function rhizospherePco2(rootDensity: number, activity: number): number {
  return 1 + PCO2_ROOT * rootDensity * activity
}

const weatheringRate = (tC: number) => Math.exp(0.06 * (tC - 20)) // Q10 ≈ 1.8

interface MineralDef {
  /** Roots' nucleation template factor (1 + k·R). */
  rootTemplate: number
  j0: number // nuclei / cell / day
  barrier: number // B in exp(−B / ln²S)
  sigmaCrit: number // BCF crossover for nodule growth
  growth: number // mm/day at σ = 1
  cementS: number // saturation above which grain coatings start to cement the pores
  cementRate: number // 1/day: fraction of the excess that cements per day
}

export const MINERALS: Record<SoilMineral, MineralDef> = {
  silica: { rootTemplate: 4, j0: 0.015, barrier: 0.08, sigmaCrit: 0.4, growth: 1.6, cementS: 1.18, cementRate: 0.25 },
  calcite: { rootTemplate: 6, j0: 0.015, barrier: 0.005, sigmaCrit: 0.25, growth: 2.2, cementS: 1.06, cementRate: 0.5 },
}

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

const MAX_SUBSTEP = 0.1 // days
export const WILT = 0.16 // relative saturation below which roots cannot pull water
const CELL_MM = CELL_H * 1000 // mm of soil per cell height
export const EVAP = 4 // mm/day potential surface evaporation
export const DEMAND = 7 // mm/day transpiration per m² of canopy for a full-size plant in full sun
export const K_ROOT = 4 // mm/day uptake per unit root density in moist soil
export const DIFF_WATER = 0.7 // 1/day capillary redistribution
export const DIFF_SOLUTE = 0.25 // 1/day solute diffusion
const EXCHANGE_RATE = 1.5 // 1/day solution ↔ exchange pool
export const CA_NEED = 0.3 // root-zone calcium concentration for full nutrition
export const CA_UPTAKE = 0.25 // calcium taken per unit water uptake per unit concentration (the rest piles up at the root surface)
const SI_UPTAKE = 0.35 // silica taken up with the transpiration stream (phytoliths)
const ROOT_ACID = 2 // silicate weathering boost from root exudates (× root density)
const PCO2_ROOT = 3 // rhizosphere pCO₂ boost (× root density × activity)
const CEMENT_PER_UNIT = 0.45 // pore fraction filled per unit of precipitated solute
const NODULE_MM3_PER_UNIT = 9000 // nodule volume per unit of solute
const MAX_CEMENT = 0.92
const CEMENT_DISSOLVE = 0.006 // pore fraction/day of cement redissolved at S = 0 (cements are durable)
export const HARDPAN = 0.5 // cement fraction roots cannot penetrate
const NUCLEATION_S = 1.03 // below this no new nodules
export const MAX_NODULES = 40
export const MAX_NODULE_RADIUS = 48 // mm
export const ROOT_SPEED = 0.07 // m/day root front advance at growth rate 1
export const SEEDLING_ROOT_DEPTH = 0.3 // m
const MIN_SPREAD = 0.35 // m

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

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
  /** Working leaf area 0–1 (default 1): a bare or withered plant transpires next to nothing. */
  canopy?: number
}

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Roots
// ---------------------------------------------------------------------------

/**
 * Depth (m) of the top of the first hardpan cell in a column at or below
 * `below` (the depth roots there have already reached), or Infinity. A hardpan
 * stops roots that have not crossed it yet; roots it engulfs keep working.
 */
function hardpanTop(cementSilica: ArrayLike<number>, cementCalcite: ArrayLike<number>, col: number, below: number): number {
  for (let row = 0; row < SOIL_ROWS; row++) {
    const i = cellIndex(col, row)
    if (row * CELL_H >= below - 1e-9 && cementSilica[i] + cementCalcite[i] >= HARDPAN) return row * CELL_H
  }
  return Infinity
}

/** Lateral half-width (m) of the root zone. */
export function rootSpread(def: RootSystemDef, depth: number): number {
  return Math.max(MIN_SPREAD, Math.min(SOIL_WIDTH / 2, def.spread * depth))
}

export interface RootFieldResult {
  roots: Float64Array // density per cell
  fronts: Float64Array // per column: depth (m) roots can reach there now (root front, or a hardpan above it)
  reach: Float64Array // per column: deepest the roots have ever reached
  blockedAt: number | null // hardpan depth under the stem, if it stops the main root
}

/** A {@link RootFieldResult} that {@link rootFieldInto} fills in place, plus whether `reach` moved. */
interface RootFieldBuffers extends RootFieldResult {
  reachChanged: boolean
}

/**
 * Root density per cell for a root front at `depth`: Gaussian laterally,
 * exponential with depth, a central taproot for taprooted species, nothing
 * below a hardpan the roots have not crossed yet (`reach`, per column), and
 * fewer roots where cement has filled the pores.
/*
 * This file is the model's public face; it lives in `soil/`: the grid, profiles
 * and state, then one file per phase (water, minerals, nodules, roots), the
 * kernel that runs them and the metrics the views read.
 */

export * from './soil/grid'
export { SOIL_PROFILE_IDS, SOIL_PROFILES, type SoilMineral, type SoilProfileDef, type SoilProfileId } from './soil/profiles'
export { createSoilState, type SoilNodule, type SoilPlant, type SoilState, type SoilWeather } from './soil/state'
export {
  HARDPAN,
  rootField,
  rootSpread,
  rootSystem,
  SPECIES_ROOTS,
  type RootFieldResult,
  type RootKind,
  type RootSystemDef,
} from './soil/roots'
export { parentFraction } from './soil/minerals'
export { calciteSolubility, MINERALS, rhizospherePco2, silicaSolubility } from './soil/solution'
export { MAX_NODULE_RADIUS, MAX_NODULES, noduleLabel } from './soil/nodules'
export { cellMoisture, cellSaturation, largestGeode, soilMetrics, type SoilMetrics } from './soil/metrics'
export { jsSoilKernel, stepSoil, type SoilInputs, type SoilKernel } from './soil/kernel'
