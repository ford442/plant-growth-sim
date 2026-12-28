/**
 * The soil under the whole bed as one volume (pure): what a profile puts in it, how a plant's
 * roots fill it, and the numbers one kernel step needs.
 *
 * It follows the per-plant slice (`SoilField.ts`): same profiles, same uptake, evaporation and
 * drainage constants, same 2.4 m of depth. What it adds is the third dimension and that there is
 * only one of it, so plants whose roots overlap drink from the same cells. What it leaves out is
 * the slow mineral story (silica, cement, nodules, hardpans): that stays in the focused plant's
 * slice, which reads its water from here.
 *
 * Every rate is given for the slice's cell size and rescaled to the grid's, so a coarse grid (the
 * tests) and the fine one (the app) are the same soil at two resolutions.
 */
import {
  CA_NEED,
  CA_UPTAKE,
  CELL_H,
  CELL_W,
  DEMAND,
  DIFF_SOLUTE,
  DIFF_WATER,
  EVAP,
  K_ROOT,
  SOIL_DEPTH,
  SOIL_PROFILES,
  WILT,
  parentFraction,
  rootSpread,
  rootSystem,
  type SoilProfileId,
} from '../SoilField'
import { clamp01, smoothstep } from '../color'
import { hash01 } from '../LSystem'
import type { SpeciesId } from '../species'
import type { WeatherState } from '../../stores/simStore'
import { MAX_SOIL_PLANTS, createRoots, gridCells, type SoilFields, type SoilGrid, type SoilRoots, type SoilStepParams } from './soilKernel'

/** Width of the square of ground the volume and the canopy grid cover, m. The bed's disk is inside it. */
export const GARDEN_WIDTH = 12.8
/** Plants grow (and seeds take) within this distance of the middle, m. */
export const GARDEN_RADIUS = 6

export const cellWidth = (g: SoilGrid) => GARDEN_WIDTH / g.nx
export const layerHeight = (g: SoilGrid) => SOIL_DEPTH / g.nk
/** Water in one cell filled to the brim, litres: what turns the kernel's pore fractions into water. */
export const cellLitres = (g: SoilGrid, profile: SoilProfileId) =>
  SOIL_PROFILES[profile].porosity * layerHeight(g) * 1000 * cellWidth(g) * (GARDEN_WIDTH / g.nz)

/** Column of the grid under a position in the bed (metres from its middle), kept inside it. */
export const gridColumn = (at: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor(((at + GARDEN_WIDTH / 2) / GARDEN_WIDTH) * n)))

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

/** Most of a cell that can be stone. */
const MAX_STONES = 0.3
/** Size of a stony patch, m. */
const PATCH = 1.1

/** Smooth noise 0–1 over the volume: one draw per corner of a coarse lattice. */
function patchiness(seed: number, x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)]
  const [u, v, w] = [smoothstep(0, 1, x - i), smoothstep(0, 1, y - j), smoothstep(0, 1, z - k)]
  const at = (a: number, b: number, c: number) => hash01((Math.imul(i + a, 73856093) ^ Math.imul(j + b, 19349663) ^ Math.imul(k + c, 83492791) ^ seed) | 0)
  const mix = (a: number, b: number, t: number) => a + (b - a) * t
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 0, 1), at(1, 0, 1), u), w),
    mix(mix(at(0, 1, 0), at(1, 1, 0), u), mix(at(0, 1, 1), at(1, 1, 1), u), w),
    v,
  )
}

const pores = new Map<string, Float32Array>()

/**
 * How much of each cell is soil rather than stone. Patchy, and stonier towards the parent rock.
 * It never changes, so it is derived (and shared, frozen by convention) rather than stored.
 */
export function porosityField(grid: SoilGrid, profile: SoilProfileId, seed: number): Float32Array {
  const key = `${grid.nx}:${grid.nz}:${grid.nk}:${profile}:${seed}`
  let pore = pores.get(key)
  if (!pore) {
    pore = new Float32Array(gridCells(grid))
    const [w, d, h] = [cellWidth(grid), GARDEN_WIDTH / grid.nz, layerHeight(grid)]
    let i = 0
    for (let k = 0; k < grid.nk; k++) {
      const depth = (k + 0.5) * h
      const rock = parentFraction(SOIL_PROFILES[profile], depth)
      for (let z = 0; z < grid.nz; z++) {
        for (let x = 0; x < grid.nx; x++) {
          const stones = smoothstep(0.45, 0.85, patchiness(seed, ((x + 0.5) * w) / PATCH, (2 * depth) / PATCH, ((z + 0.5) * d) / PATCH))
          pore[i++] = 1 - MAX_STONES * stones * (0.35 + 0.65 * rock)
        }
      }
    }
    if (pores.size >= 4) pores.delete(pores.keys().next().value!) // (a few profiles tried in one session)
    pores.set(key, pore)
  }
  return pore
}

/** What a step changes; `pore` comes from {@link porosityField}. */
export type VolumeFields = Pick<SoilFields, 'water' | 'solute' | 'uptake'>

/** Calcium held per unit of concentration, besides what is in solution. */
const exchangeOf = (profile: SoilProfileId) => SOIL_PROFILES[profile].exchange * SOIL_PROFILES[profile].fieldCapacity

/** The solute of a pore space at field capacity in fresh ground: what "normal" calcium looks like. */
export const normalSolute = (profile: SoilProfileId) => SOIL_PROFILES[profile].calcium0 * (SOIL_PROFILES[profile].fieldCapacity + exchangeOf(profile))

/** The volume a few days after rain, moister with depth, like a fresh slice. */
export function createVolume(grid: SoilGrid, profile: SoilProfileId, seed: number): VolumeFields {
  const p = SOIL_PROFILES[profile]
  const pore = porosityField(grid, profile, seed)
  const water = new Float32Array(pore.length)
  const solute = new Float32Array(pore.length)
  const layer = grid.nx * grid.nz
  for (let k = 0; k < grid.nk; k++) {
    const wet = Math.min(0.95, p.fieldCapacity + 0.08 + 0.12 * (k / grid.nk))
    for (let i = k * layer; i < (k + 1) * layer; i++) {
      water[i] = wet * pore[i]
      solute[i] = p.calcium0 * (water[i] + exchangeOf(profile))
    }
  }
  return { water, solute, uptake: new Float32Array(pore.length) }
}

// ---------------------------------------------------------------------------
// Roots
// ---------------------------------------------------------------------------

export interface RootedPlant {
  species: SpeciesId
  x: number
  z: number
  rootDepth: number
}

/** Average of `exp(−(d / spread)²)` over a cell, from four points in it: a seedling is narrower than a coarse cell. */
function lateral(from: number, width: number, at: number, spread: number): number {
  let sum = 0
  for (let q = 0; q < 4; q++) {
    const d = (from + ((q + 0.5) / 4) * width - at) / spread
    sum += Math.exp(-d * d)
  }
  return sum / 4
}

/** Density below this is left out of the plant's box. */
const REACH = 2

/** Fill row `p` of `roots` with a plant's root system: Gaussian outwards, exponential downwards to its root front. */
export function writeRoots(roots: SoilRoots, p: number, grid: SoilGrid, plant: RootedPlant): void {
  const def = rootSystem(plant.species)
  const { nx, nz, nk } = grid
  const [w, d, h] = [cellWidth(grid), GARDEN_WIDTH / nz, layerHeight(grid)]
  const spread = rootSpread(def, plant.rootDepth)
  const efold = def.concentration * plant.rootDepth + 0.08
  const edge = GARDEN_WIDTH / 2
  for (let i = 0; i < nx; i++) roots.x[p * nx + i] = lateral(i * w - edge, w, plant.x, spread)
  for (let i = 0; i < nz; i++) roots.z[p * nz + i] = lateral(i * d - edge, d, plant.z, spread)
  let layers = 0
  for (let k = 0; k < nk; k++) {
    // the layer the front is in counts for the part of it the roots have reached
    const reached = clamp01((plant.rootDepth - k * h) / h)
    roots.k[p * nk + k] = reached * Math.exp(-((k + 0.5) * h) / efold)
    if (reached > 0) layers = k + 1
  }
  const x0 = gridColumn(plant.x - REACH * spread, nx) & ~3
  const x1 = (gridColumn(plant.x + REACH * spread, nx) + 4) & ~3
  roots.box.set([x0, x1, gridColumn(plant.z - REACH * spread, nz), gridColumn(plant.z + REACH * spread, nz) + 1, layers], p * 5)
}

// ---------------------------------------------------------------------------
// Demand and one step's parameters
// ---------------------------------------------------------------------------

/** How hard the air pulls on the bare surface's water, relative (temperature and dryness; as in the slice). Leaves have their own law: `stomata.ts`. */
export const airDryness = (w: Pick<WeatherState, 'temperature' | 'humidity' | 'wind'>) =>
  clamp01((w.temperature + 5) / 30) * (0.35 + 0.65 * (1 - w.humidity)) * (1 + 0.05 * w.wind)

/** Water a plant loses in the dark or when bare, as mm/day over its canopy: a dry soil shows at night too. */
const MAINTENANCE = 0.25

const canopyMetres = (species: SpeciesId, biomass: number, rootDepth: number) => {
  const size = Math.min(1.6, 0.35 + biomass * 0.6)
  const radius = rootSpread(rootSystem(species), rootDepth) * Math.min(1, size)
  return { size, area: Math.PI * radius * radius }
}

/** Water a plant asks for, litres/day. `transpiration` is what its leaves let out (`physiology.ts`), as in the slice. */
export function waterDemand(species: SpeciesId, biomass: number, rootDepth: number, transpiration: number): number {
  const { size, area } = canopyMetres(species, biomass, rootDepth)
  return (DEMAND * transpiration + MAINTENANCE) * size * area
}

/** What the weather did since the last soil step. */
export interface SoilForcing {
  /** Rain, mm. */
  rain: number
  /** Air dryness × days. */
  drying: number
  /** °C, following the air with two days' lag. */
  temperature: number
}

/** The kernel's parameters for one step of `days`, with the roots and pulls the caller has written. */
export function volumeParams(grid: SoilGrid, profile: SoilProfileId, forcing: SoilForcing, days: number, roots: SoilRoots): SoilStepParams {
  const p = SOIL_PROFILES[profile]
  const h = layerHeight(grid)
  const poreMm = p.porosity * h * 1000
  const lateralScale = (CELL_W / cellWidth(grid)) ** 2
  const verticalScale = (CELL_H / h) ** 2
  const warmth = Math.exp(0.06 * (forcing.temperature - 20))
  const exchange = exchangeOf(profile)
  const weathering = new Float32Array(grid.nk)
  for (let k = 0; k < grid.nk; k++) {
    // the slice dissolves into the pore water; here the same amount goes into pore water and exchange sites together
    weathering[k] = (p.calciteWeathering * parentFraction(p, (k + 0.5) * h) * warmth * p.fieldCapacity) / (p.fieldCapacity + exchange)
  }
  return {
    rain: forcing.rain / days / poreMm,
    evaporation: (EVAP * (forcing.drying / days)) / poreMm,
    conductivity: (p.conductivity * CELL_H) / h,
    fieldCapacity: p.fieldCapacity,
    wilt: WILT,
    waterLateral: (DIFF_WATER / 2) * lateralScale,
    waterVertical: (DIFF_WATER / 2) * verticalScale,
    soluteLateral: (DIFF_SOLUTE / 2) * lateralScale,
    soluteVertical: (DIFF_SOLUTE / 2) * verticalScale,
    rootUptake: (K_ROOT * (h / CELL_H)) / poreMm,
    selectivity: CA_UPTAKE,
    exchange,
    equilibrium: Math.exp(-0.012 * (forcing.temperature - 20)),
    weathering,
    roots,
  }
}

/** Root-zone calcium, 0–1, as the plant feels it. */
export const nutrientOf = (calcium: number) => clamp01(calcium / CA_NEED)

/** Scratch root profiles for a grid (reused by every step; nothing in them outlives one). */
const rootScratch = new Map<string, SoilRoots>()
export function rootsFor(grid: SoilGrid): SoilRoots {
  const key = `${grid.nx}:${grid.nz}:${grid.nk}`
  let r = rootScratch.get(key)
  if (!r) rootScratch.set(key, (r = createRoots(grid)))
  return r
}

export { MAX_SOIL_PLANTS }

// ---------------------------------------------------------------------------
// Readings
// ---------------------------------------------------------------------------

/** Relative saturation of the top 30 cm at a place in the bed, 0–1: what a seed lies in. */
export function topsoilMoisture(grid: SoilGrid, water: Float32Array, pore: Float32Array, x: number, z: number): number {
  const c = gridColumn(z, grid.nz) * grid.nx + gridColumn(x, grid.nx)
  const layers = Math.max(1, Math.round(0.3 / layerHeight(grid)))
  let sum = 0
  for (let k = 0; k < layers; k++) {
    const i = k * grid.nx * grid.nz + c
    sum += water[i] / pore[i]
  }
  return clamp01(sum / layers)
}

/** Relative saturation of the volume at a point, 0–1. `depth` in metres. */
export function saturationAt(grid: SoilGrid, water: Float32Array, pore: Float32Array, x: number, z: number, depth: number): number {
  const k = Math.max(0, Math.min(grid.nk - 1, Math.floor(depth / layerHeight(grid))))
  const i = (k * grid.nz + gridColumn(z, grid.nz)) * grid.nx + gridColumn(x, grid.nx)
  return clamp01(water[i] / pore[i])
}
