/** Root architecture per species, the root density field and how the front deepens. */

import * as color from '../color'
import type { SpeciesId } from '../species'
import * as grid from './grid'

// Bound to locals: under a module transform that reads imports as live properties (Vite's, which the
// tests and benchmarks run on) an import used inside a per-cell loop costs a property read each time.
const { clamp01 } = color
const { CELL_H, cellIndex, cellX, cellZ, SOIL_CELLS, SOIL_COLS, SOIL_ROWS, SOIL_WIDTH } = grid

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

/** Cement fraction roots cannot penetrate. */
export const HARDPAN = 0.5
export const ROOT_SPEED = 0.07 // m/day root front advance at growth rate 1
export const SEEDLING_ROOT_DEPTH = 0.3 // m
const MIN_SPREAD = 0.35 // m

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
export interface RootFieldBuffers extends RootFieldResult {
  reachChanged: boolean
}

/**
 * Root density per cell for a root front at `depth`: Gaussian laterally,
 * exponential with depth, a central taproot for taprooted species, nothing
 * below a hardpan the roots have not crossed yet (`reach`, per column), and
 * fewer roots where cement has filled the pores.
 */
export function rootField(
  def: RootSystemDef,
  depth: number,
  cementSilica: ArrayLike<number>,
  cementCalcite: ArrayLike<number>,
  reach: ArrayLike<number> = new Float64Array(SOIL_COLS),
): RootFieldResult {
  const out: RootFieldBuffers = {
    roots: new Float64Array(SOIL_CELLS),
    fronts: new Float64Array(SOIL_COLS),
    reach: new Float64Array(SOIL_COLS),
    blockedAt: null,
    reachChanged: false,
  }
  rootFieldInto(out, def, depth, cementSilica, cementCalcite, reach)
  return out
}

/**
 * {@link rootField} written into `out` instead of allocating. `out.reach` may be
 * the very array passed as `reach` (each column reads its own entry before
 * writing it); `out.roots` and `out.fronts` are cleared and refilled.
 */
export function rootFieldInto(
  out: RootFieldBuffers,
  def: RootSystemDef,
  depth: number,
  cementSilica: ArrayLike<number>,
  cementCalcite: ArrayLike<number>,
  reach: ArrayLike<number>,
): void {
  const { roots, fronts, reach: nextReach } = out
  roots.fill(0)
  const spread = rootSpread(def, depth)
  const centre = SOIL_COLS / 2 // the stem sits between cols centre-1 and centre
  let blockedAt: number | null = null
  let reachChanged = false
  for (let col = 0; col < SOIL_COLS; col++) {
    const x = cellX(col)
    const reachHere = reach[col]
    const pan = hardpanTop(cementSilica, cementCalcite, col, reachHere)
    const front = Math.min(depth, pan)
    if ((col === centre || col === centre - 1) && pan < depth) blockedAt = blockedAt === null ? pan : Math.min(blockedAt, pan)
    const efold = def.concentration * front + 0.08
    const lateral = Math.exp(-((x / spread) ** 2))
    const tap = def.kind === 'taproot' ? 0.6 * Math.exp(-((x / 0.16) ** 2)) : 0
    let deepest = 0
    for (let row = 0; row < SOIL_ROWS; row++) {
      const z = cellZ(row)
      if (z > front) break
      const i = cellIndex(col, row)
      // roots proliferate just above a hardpan (perched water, nowhere else to go)
      const perched = pan < depth && z > pan - CELL_H * 1.5 ? 1.35 : 1
      const r = (Math.exp(-z / efold) * lateral + tap) * perched
      roots[i] = clamp01(r) * (1 - clamp01(cementSilica[i] + cementCalcite[i]))
      if (r > 0.04) deepest = z
    }
    fronts[col] = front
    const next = deepest > 0 ? Math.max(reachHere, Math.min(front, deepest + CELL_H / 2)) : reachHere
    if (next !== reachHere) reachChanged = true
    nextReach[col] = next
  }
  out.blockedAt = blockedAt
  out.reachChanged = reachChanged
}

/** The deepest root's depth after `dt` days: roots deepen with growth, up to the species' depth. */
export function deepenRoots(def: RootSystemDef, rootDepth: number, growth: number, dt: number): number {
  return Math.min(
    def.maxDepth,
    rootDepth + ROOT_SPEED * clamp01(growth) * (1 - rootDepth / (def.maxDepth + 0.05)) * dt,
  )
}
