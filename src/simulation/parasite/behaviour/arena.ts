/**
 * The arena: the patch of rodent habitat the behavioural layer plays out on, and
 * the cat-odour field over it.
 *
 * Pure geometry and one scalar field. The field is a `Float64Array` stepped with
 * module-level scratch buffers, exactly as the soil kernel does
 * (`simulation/soil/scratch.ts`): every cell of a scratch buffer is written
 * before any of it is read, nothing in it outlives a call, and nothing returned
 * aliases it. Parameters are tagged against
 * `docs/research/toxoplasma-gondii-parameters.md` §11A.5.
 */

/** Arena side, metres. TUNING — a field a person can read top-down (§11A.5). */
export const ARENA_SIZE = 40

/** Odour grid resolution. TUNING — 64² is the size the acceptance budget names. */
export const ODOUR_CELLS = 64

/** Metres per odour cell. */
export const ODOUR_CELL = ARENA_SIZE / ODOUR_CELLS

/** Half the arena, so positions run −HALF…+HALF about the origin. */
export const ARENA_HALF = ARENA_SIZE / 2

/**
 * Odour decay, per lesion hour. DERIVED — a ~2 day half-life (§11A.5).
 *
 * The figure has to be a *territory* signal, not a footprint: a felid scent mark
 * stays detectable to a rodent for days, and a cat re-marks the ground it
 * patrols constantly. A mark that faded in hours would leave an avoidant rodent
 * with no lasting no-go area to avoid, which is the thing the phenotype removes.
 */
export const ODOUR_HALF_LIFE_HOURS = 48
export const ODOUR_DECAY = Math.LN2 / ODOUR_HALF_LIFE_HOURS

/** Diffusion coefficient of the 5-point Laplacian, per lesion hour. TUNING. */
export const ODOUR_DIFFUSION = 0.12

/** Concentration a prowling cat lays down in its own cell, per lesion hour. TUNING. */
export const ODOUR_DEPOSIT = 1.4

/** A point on the arena floor, metres, in the view's own x/z plane. */
export interface Vec2 {
  x: number
  z: number
}

export const vec2 = (x = 0, z = 0): Vec2 => ({ x, z })

/** Clamp a coordinate inside the arena. */
export const inArena = (v: number): number => (v < -ARENA_HALF ? -ARENA_HALF : v > ARENA_HALF ? ARENA_HALF : v)

/** Grid column/row of a metre coordinate, clamped to the grid. */
export function cellOf(v: number): number {
  const i = Math.floor((v + ARENA_HALF) / ODOUR_CELL)
  return i < 0 ? 0 : i > ODOUR_CELLS - 1 ? ODOUR_CELLS - 1 : i
}

/** Row-major index of a position. */
export const odourIndex = (p: Vec2): number => cellOf(p.z) * ODOUR_CELLS + cellOf(p.x)

/** Odour at a position. */
export const odourAt = (field: Float64Array, p: Vec2): number => field[odourIndex(p)]

/** A fresh, empty field. */
export const createOdourField = (): Float64Array => new Float64Array(ODOUR_CELLS * ODOUR_CELLS)

/**
 * Spatial gradient of the field at `p`, in concentration per metre, by central
 * differences on the grid. This is the only thing a rodent senses: its sign
 * decides whether a flee becomes an approach.
 */
export function odourGradient(field: Float64Array, p: Vec2, out: Vec2): Vec2 {
  const cx = cellOf(p.x)
  const cz = cellOf(p.z)
  const x0 = cx > 0 ? cx - 1 : cx
  const x1 = cx < ODOUR_CELLS - 1 ? cx + 1 : cx
  const z0 = cz > 0 ? cz - 1 : cz
  const z1 = cz < ODOUR_CELLS - 1 ? cz + 1 : cz
  const spanX = (x1 - x0) * ODOUR_CELL
  const spanZ = (z1 - z0) * ODOUR_CELL
  out.x = spanX > 0 ? (field[cz * ODOUR_CELLS + x1] - field[cz * ODOUR_CELLS + x0]) / spanX : 0
  out.z = spanZ > 0 ? (field[z1 * ODOUR_CELLS + cx] - field[z0 * ODOUR_CELLS + cx]) / spanZ : 0
  return out
}

// ---------------------------------------------------------------------------
// Stepping the field
// ---------------------------------------------------------------------------

/**
 * Scratch for one diffusion pass. Module-level and reused, so a settle step
 * allocates nothing. **Not re-entrant**: `diffuseOdour` writes every cell of it
 * before reading any, and copies the result out before returning, so nothing in
 * it outlives the call and nothing returned aliases it.
 */
const scratch = new Float64Array(ODOUR_CELLS * ODOUR_CELLS)

/**
 * Diffuse and decay `field` **in place** over `hours`. The caller owns the
 * array: a system that must not touch the world it was given copies the field
 * first (`behaviourSystem` does).
 *
 * The Laplacian is explicit, so the pass is only stable while
 * `ODOUR_DIFFUSION * hours <= 0.25`; the settle step is a quarter of an hour and
 * the coefficient is 0.12, which leaves two orders of margin. The factor is
 * clamped all the same, because the debug panel can move the clock.
 */
export function diffuseOdour(field: Float64Array, hours: number): void {
  if (hours <= 0) return
  const k = Math.min(0.25, ODOUR_DIFFUSION * hours)
  const keep = Math.exp(-ODOUR_DECAY * hours)
  for (let z = 0; z < ODOUR_CELLS; z++) {
    const row = z * ODOUR_CELLS
    const up = (z > 0 ? z - 1 : 0) * ODOUR_CELLS
    const down = (z < ODOUR_CELLS - 1 ? z + 1 : ODOUR_CELLS - 1) * ODOUR_CELLS
    for (let x = 0; x < ODOUR_CELLS; x++) {
      const here = field[row + x]
      const left = field[row + (x > 0 ? x - 1 : 0)]
      const right = field[row + (x < ODOUR_CELLS - 1 ? x + 1 : ODOUR_CELLS - 1)]
      // every cell of the scratch is written here, before anything reads it
      scratch[row + x] = (here + k * (left + right + field[up + x] + field[down + x] - 4 * here)) * keep
    }
  }
  field.set(scratch)
}

/** Lay odour down at `p`, as a prowling cat does. */
export function depositOdour(field: Float64Array, p: Vec2, hours: number): void {
  const i = odourIndex(p)
  field[i] = Math.min(4, field[i] + ODOUR_DEPOSIT * hours)
}

/** Total odour in the field — a cheap "how marked is this arena" readout. */
export function odourTotal(field: Float64Array): number {
  let sum = 0
  for (let i = 0; i < field.length; i++) sum += field[i]
  return sum
}
