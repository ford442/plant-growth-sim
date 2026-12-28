/**
 * One stoma seen face-on, as three strips of quads that move with its aperture (pure): the pair of
 * guard cells, the living inside of each, and the pore between them. Lengths are fractions of the
 * stoma's length, its long axis along y.
 *
 * Guard cells swell to open. They are tied to each other at both ends and their wall is thick on
 * the side of the pore, so a pair that takes up water can only bow apart.
 */

/** Quads along each guard cell. */
export const ROWS = 28
/** The pore's half length. */
const PORE = 0.32
/** Thickness of the wall round the outside, and by the pore. */
const WALL = 0.018
const INNER_WALL = 0.045

export interface StomaShape {
  /** x, y, z per vertex: left guard cell, then right; two vertices a row. */
  guard: Float32Array
  lumen: Float32Array
  pore: Float32Array
}

export const createStomaShape = (): StomaShape => ({
  guard: new Float32Array((ROWS + 1) * 2 * 2 * 3),
  lumen: new Float32Array((ROWS + 1) * 2 * 2 * 3),
  pore: new Float32Array((ROWS + 1) * 2 * 3),
})

/** Triangles for `strips` strips of {@link ROWS} quads laid out one after another. */
export function stripIndex(strips: number): number[] {
  const out: number[] = []
  for (let s = 0; s < strips; s++) {
    for (let j = 0; j < ROWS; j++) {
      const o = s * (ROWS + 1) * 2 + j * 2
      out.push(o, o + 1, o + 2, o + 2, o + 1, o + 3)
    }
  }
  return out
}

/** Half width of the pore at `y`, for a pore `gape` wide in the middle. */
function gap(y: number, gape: number, grass: boolean): number {
  const t = Math.min(1, Math.abs(y) / PORE)
  return (gape / 2) * (grass ? 1 - t ** 6 : 1 - t * t)
}

/** Outer edge of a guard cell at `y`: a kidney that bows out as it fills, or a grass's dumbbell. */
function edge(y: number, gape: number, grass: boolean): number {
  const t = Math.min(1, Math.abs(y) * 2)
  if (grass) return (0.12 + 0.12 * Math.min(1, Math.max(0, (t - 0.45) / 0.3)) + gape * 0.5) * Math.sqrt(Math.max(0, 1 - t ** 8))
  return (0.31 + gape * 0.32) * Math.sqrt(Math.max(0, 1 - t * t))
}

/** Shape the stoma for a pore `gape` wide in the middle (a fraction of its length, `poreWidth ÷ stomaLength`). */
export function shapeStoma(gape: number, grass: boolean, out: StomaShape): void {
  const row = (into: Float32Array, strip: number, j: number, a: number, b: number, y: number) => {
    const o = (strip * (ROWS + 1) + j) * 6
    into[o] = a
    into[o + 1] = y
    into[o + 3] = b
    into[o + 4] = y
  }
  for (let j = 0; j <= ROWS; j++) {
    const v = (j / ROWS) * 2 - 1
    const y = v * 0.5
    const [inner, outer] = [gap(y, gape, grass), edge(y, gape, grass)]
    const wide = Math.max(inner, outer)
    row(out.guard, 0, j, -wide, -inner, y)
    row(out.guard, 1, j, inner, wide, y)
    // the inside of the cell stops short of the ends, where the pair is joined
    const yl = v * (0.5 - WALL * 1.6)
    const from = gap(yl, gape, grass) + INNER_WALL * (1 - 0.6 * Math.abs(v))
    const to = Math.max(from, edge(yl, gape, grass) - WALL)
    row(out.lumen, 0, j, -to, -from, yl)
    row(out.lumen, 1, j, from, to, yl)
    const yp = v * PORE
    const half = gap(yp, gape, grass)
    row(out.pore, 0, j, -half, half, yp)
  }
}

/** The middle of the right guard cell at `y`, for what is drawn inside it. */
export function guardMiddle(y: number, gape: number, grass: boolean): number {
  return (gap(y, gape, grass) + INNER_WALL + edge(y, gape, grass)) / 2
}
