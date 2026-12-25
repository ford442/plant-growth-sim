/**
 * The shared soil's dense field kernel: what it reads, what it writes, and the constants of one
 * step (pure data, no backend).
 *
 * The volume under the bed is `nx × nz × nk` cells, struct-of-arrays in `Float32Array`s, one
 * layer after another: `index = (k · nz + z) · nx + x`, with `k` counting down from the surface.
 * One step moves water and dissolved calcium through all of it:
 *
 *  1. **column pass**, top to bottom and back: rain fills the top layers, the surface
 *     evaporates, gravity drains what is above field capacity (carrying solute);
 *  2. **diffusion** between the six neighbours (Jacobi): capillary flow down the
 *     relative-saturation gradient, solute with it (upwind) and by its own gradient;
 *  3. **roots**: each plant's root density, times how hard it is pulling, is summed into a sink;
 *     every cell gives what it can down to the wilting point; weathering puts calcium back;
 *  4. **totals per plant**: what it got, what it could get now, and the calcium round its roots.
 *
 * Plants sharing a cell therefore share its water in proportion to root density × pull, and
 * whoever empties it first empties it for both. That is the whole of competition below ground.
 *
 * There are three implementations of {@link SoilKernel.step}: `js` (`kernels/js.ts`, the
 * reference), `wasm` (`native/soil/soil_kernel.cpp`, SIMD) and `webgpu` (`kernels/webgpu.ts`).
 * The first two are **bit-identical**: each arithmetic step is one correctly rounded f32
 * operation (+ − × ÷ √, compare-and-select), done in the same order on both sides, and every
 * transcendental is folded into {@link compileStep} beforehand. So a journal recorded on one
 * replays exactly on the other. WebGPU makes no such promise about rounding; it agrees within a
 * tolerance (`bench/soil.html` checks it on a device).
 */

export interface SoilGrid {
  /** Cells across the bed (a multiple of 4: the SIMD width). */
  readonly nx: number
  readonly nz: number
  /** Layers, from the surface down. */
  readonly nk: number
}

/** 0.2 m × 0.2 m × 7.5 cm cells: 131 072 of them. */
export const GARDEN_GRID: SoilGrid = { nx: 64, nz: 64, nk: 32 }

export const gridCells = (g: SoilGrid) => g.nx * g.nz * g.nk

/** The fields of the volume. A step writes `water`, `solute` and `uptake` in place. */
export interface SoilFields {
  /** Water as a fraction of the pore space of a cell without stones (≤ `pore`). */
  water: Float32Array
  /** Calcium, dissolved and exchangeable together (concentration × (water + exchange)). */
  solute: Float32Array
  /** Open pore fraction, 0–1: how much of the cell is not stone. Never written. */
  pore: Float32Array
  /** Water the roots took from each cell in the last step (same unit as `water`). */
  uptake: Float32Array
}

/** Most plants one step can serve. */
export const MAX_SOIL_PLANTS = 32

/**
 * The root systems, as separable profiles: plant `p`'s density in a cell is
 * `x[p·nx + ix] · z[p·nz + iz] · k[p·nk + ik]`, and zero outside its box.
 */
export interface SoilRoots {
  count: number
  x: Float32Array
  z: Float32Array
  k: Float32Array
  /** Five per plant: x from / to, z from / to, layers (`to` is exclusive; x from is a multiple of 4, x to rounds up to one). */
  box: Int32Array
  /** How hard each plant pulls, 0–1: 1 = everything its roots can deliver. */
  pull: Float32Array
}

export function createRoots(grid: SoilGrid): SoilRoots {
  return {
    count: 0,
    x: new Float32Array(MAX_SOIL_PLANTS * grid.nx),
    z: new Float32Array(MAX_SOIL_PLANTS * grid.nz),
    k: new Float32Array(MAX_SOIL_PLANTS * grid.nk),
    box: new Int32Array(MAX_SOIL_PLANTS * 5),
    pull: new Float32Array(MAX_SOIL_PLANTS),
  }
}

/** The physics of one step, in rates per day. {@link compileStep} turns it into the step's constants. */
export interface SoilStepParams {
  /** Rain reaching the ground, pore fractions of one layer per day. */
  rain: number
  /** Evaporation from a saturated surface, pore fractions of the top layer per day. */
  evaporation: number
  /** Drainage rate of water above field capacity, 1/day. */
  conductivity: number
  /** Relative saturation held against gravity, and the one below which roots pull nothing. */
  fieldCapacity: number
  wilt: number
  /** Capillary exchange with a neighbour beside / above and below, 1/day. */
  waterLateral: number
  waterVertical: number
  /** The same for the solute's own diffusion. */
  soluteLateral: number
  soluteVertical: number
  /** Uptake of a unit of root density in moist soil, pore fractions per day. */
  rootUptake: number
  /** Calcium taken per unit water taken, per unit concentration. */
  selectivity: number
  /** Exchangeable calcium per unit concentration (buffers the solution). */
  exchange: number
  /** Concentration weathering works towards, and how fast in each layer (1/day, `nk` of them). */
  equilibrium: number
  weathering: Float32Array
  roots: SoilRoots
}

/** What a step reports back: per plant (indexed as `roots`), and for the whole volume (sums over cells). */
export interface SoilTotals {
  /** Water taken by each plant over the step, Σ over cells of pore fractions. */
  uptake: Float64Array
  /** What each could take per day now, pulling at 1, in the soil the step left. */
  potential: Float64Array
  /** Root-weighted calcium concentration. */
  calcium: Float64Array
  runoff: number
  evaporated: number
  drained: number
}

export const createTotals = (): SoilTotals => ({
  uptake: new Float64Array(MAX_SOIL_PLANTS),
  potential: new Float64Array(MAX_SOIL_PLANTS),
  calcium: new Float64Array(MAX_SOIL_PLANTS),
  runoff: 0,
  evaporated: 0,
  drained: 0,
})

export type SoilBackendId = 'js' | 'wasm' | 'webgpu'

/** A CPU backend: runs where it is called, on the fields it is given, in place. */
export interface SoilKernel {
  readonly id: 'js' | 'wasm'
  readonly grid: SoilGrid
  step(fields: SoilFields, params: SoilStepParams, days: number): SoilTotals
}

/**
 * A backend whose fields live elsewhere (a GPU). `upload` hands it the volume, `step` advances
 * its own copy and resolves with the totals, `download` writes that copy back into `fields`.
 */
export interface AsyncSoilKernel {
  readonly id: 'webgpu'
  readonly grid: SoilGrid
  upload(fields: SoilFields): void
  step(params: SoilStepParams, days: number): Promise<SoilTotals>
  download(fields: SoilFields): Promise<void>
  dispose(): void
}

/** Longest step the explicit scheme is run at, days; a longer one is refused. */
export const MAX_SOIL_STEP = 1 / 8

/** Layers rain can soak into within a step (0.6 m of a 2.4 m profile); the rest runs off. */
export const soakLayers = (grid: SoilGrid) => Math.max(1, Math.round(grid.nk / 4))

/** Offsets into the constant block. `WEATHERING` starts the `nk` per-layer values. */
export const C = {
  RAIN: 0,
  EVAPORATION: 1,
  DRAIN: 2,
  FIELD_CAPACITY: 3,
  WILT: 4,
  INV_BAND: 5,
  WATER_LATERAL: 6,
  WATER_VERTICAL: 7,
  SOLUTE_LATERAL: 8,
  SOLUTE_VERTICAL: 9,
  ROOT: 10,
  SELECTIVITY: 11,
  EXCHANGE: 12,
  EQUILIBRIUM: 13,
  ROOT_PER_DAY: 14,
  WEATHERING: 16,
} as const

export const constantCount = (grid: SoilGrid) => C.WEATHERING + grid.nk

/**
 * The constants of one step of `days`, as the f32 values every backend reads. All the
 * exponentials and unit changes happen here, once, in f64: the backends only add, multiply,
 * divide, take square roots and compare.
 */
export function compileStep(out: Float32Array, grid: SoilGrid, p: SoilStepParams, days: number): Float32Array {
  if (!(days > 0) || days > MAX_SOIL_STEP + 1e-12) throw new RangeError(`soil step of ${days} days (at most ${MAX_SOIL_STEP})`)
  out[C.RAIN] = p.rain * days
  out[C.EVAPORATION] = p.evaporation * days
  out[C.DRAIN] = 1 - Math.exp(-p.conductivity * days)
  out[C.FIELD_CAPACITY] = p.fieldCapacity
  out[C.WILT] = p.wilt
  out[C.INV_BAND] = 1 / (p.fieldCapacity - p.wilt)
  out[C.WATER_LATERAL] = p.waterLateral * days
  out[C.WATER_VERTICAL] = p.waterVertical * days
  out[C.SOLUTE_LATERAL] = p.soluteLateral * days
  out[C.SOLUTE_VERTICAL] = p.soluteVertical * days
  out[C.ROOT] = p.rootUptake * days
  out[C.SELECTIVITY] = p.selectivity
  out[C.EXCHANGE] = p.exchange
  out[C.EQUILIBRIUM] = p.equilibrium
  out[C.ROOT_PER_DAY] = p.rootUptake
  for (let k = 0; k < grid.nk; k++) out[C.WEATHERING + k] = 1 - Math.exp(-p.weathering[k] * days)
  return out
}
