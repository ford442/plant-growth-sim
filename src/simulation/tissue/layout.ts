/** Read-only views of a tissue state: cells laid out along a radius, rings and whole-stem numbers. */

import { currentRing, cyclePhase, isMitotic, type CyclePhase } from './cycle'
import type { TissueCell, RadialFile, TissueState } from './state'

// Primary (first-year) structure, shown until secondary growth pushes it out.
export const PITH_CELLS = 2
export const PITH_CELL_SIZE = 35
export const PRIMARY_XYLEM_CELLS = 2
export const PRIMARY_XYLEM_SIZE = 25
export const PITH_RADIUS = PITH_CELLS * PITH_CELL_SIZE
export const PRIMARY_RADIUS = PITH_RADIUS + PRIMARY_XYLEM_CELLS * PRIMARY_XYLEM_SIZE
export const CORTEX_CELLS = 2
export const CORTEX_SIZE = 30
export const EPIDERMIS_SIZE = 10

export type LayoutKind =
  | 'pith'
  | 'primaryXylem'
  | 'xylem'
  | 'cambium'
  | 'phloem'
  | 'cortex'
  | 'epidermis'

/**
 * Walks one file outwards-from-the-cambium and reports every cell as
 * `[kind, x0, x1, cell]`, with `x` in µm along the radius measured from the
 * *centre of the cambial cell* (positive = towards the bark). Anchoring on the
 * cambium keeps it still on screen while older wood slides inwards as new cells
 * enlarge. Primary tissue (pith, first xylem) only appears until secondary wood
 * has pushed it out of the window.
 */
export function layoutFile(
  f: RadialFile,
  visit: (kind: LayoutKind, x0: number, x1: number, cell: TissueCell | null, index: number) => void,
): void {
  const half = f.cambium.size / 2
  visit('cambium', -half, half, null, 0)

  let x = -half
  for (let i = f.xylem.length - 1; i >= 0; i--) {
    const c = f.xylem[i]
    visit('xylem', x - c.size, x, c, i)
    x -= c.size
  }
  if (f.retired === 0) {
    for (let i = 0; i < PRIMARY_XYLEM_CELLS; i++) {
      visit('primaryXylem', x - PRIMARY_XYLEM_SIZE, x, null, i)
      x -= PRIMARY_XYLEM_SIZE
    }
    for (let i = 0; i < PITH_CELLS; i++) {
      visit('pith', x - PITH_CELL_SIZE, x, null, i)
      x -= PITH_CELL_SIZE
    }
  }

  x = half
  for (let i = 0; i < f.phloem.length; i++) {
    const c = f.phloem[i]
    visit('phloem', x, x + c.size, c, i)
    x += c.size
  }
  for (let i = 0; i < CORTEX_CELLS; i++) {
    visit('cortex', x, x + CORTEX_SIZE, null, i)
    x += CORTEX_SIZE
  }
  visit('epidermis', x, x + EPIDERMIS_SIZE, null, 0)
}

export interface RingBand {
  index: number
  /** Radii from the pith centre, µm. */
  inner: number
  earlyOuter: number
  outer: number
  /** Mean enlargement stress while the ring was laid down, 0 (none) – 1 (drought). */
  stress: number
  /** False for the season still in progress. */
  complete: boolean
}

/** Mean xylem rings across the files, innermost first. */
export function ringProfile(state: TissueState): RingBand[] {
  const n = state.rings.length
  const liveWidth = new Float64Array(n)
  const liveEarly = new Float64Array(n)
  for (const f of state.files) {
    for (const c of f.xylem) {
      liveWidth[c.ring] += c.size
      if (c.early) liveEarly[c.ring] += c.size
    }
  }
  const files = state.files.length
  const current = currentRing(state)
  const out: RingBand[] = []
  let r = PRIMARY_RADIUS
  for (let i = 0; i < n; i++) {
    const rec = state.rings[i]
    const width = (rec.width + liveWidth[i]) / files
    const early = (rec.earlyWidth + liveEarly[i]) / files
    out.push({
      index: i,
      inner: r,
      earlyOuter: r + early,
      outer: r + width,
      stress: rec.births > 0 ? rec.stress / rec.births : 0,
      complete: i < current,
    })
    r += width
  }
  return out
}

export interface StemMetrics {
  /** Radius to the outside of the xylem, µm. */
  xylemRadius: number
  /** Radius to the outside of the stem, µm. */
  stemRadius: number
  /** Mean radial extent of the conducting phloem, µm. */
  phloemWidth: number
  /** Completed growth rings. */
  ringsComplete: number
  /** Mean width of the last completed ring, µm (0 before the first ring closes). */
  lastRingWidth: number
  /** Files currently in mitosis. */
  mitotic: number
  phaseCounts: Record<CyclePhase, number>
}

/** Pass `profile` if the caller already has it, to avoid walking the rings twice. */
export function stemMetrics(state: TissueState, profile: RingBand[] = ringProfile(state)): StemMetrics {
  const xylemRadius = profile.length ? profile[profile.length - 1].outer : PRIMARY_RADIUS
  let phloem = 0
  const phaseCounts: Record<CyclePhase, number> = {
    G1: 0,
    S: 0,
    G2: 0,
    prophase: 0,
    metaphase: 0,
    anaphase: 0,
    telophase: 0,
  }
  let mitotic = 0
  let cambium = 0
  for (const f of state.files) {
    for (const p of f.phloem) phloem += p.size
    cambium += f.cambium.size
    phaseCounts[cyclePhase(f.cambium.cycle)]++
    if (isMitotic(f.cambium.cycle)) mitotic++
  }
  const files = state.files.length
  const phloemWidth = phloem / files
  const stemRadius =
    xylemRadius + cambium / files + phloemWidth + CORTEX_CELLS * CORTEX_SIZE + EPIDERMIS_SIZE
  const ringsComplete = currentRing(state)
  const last = ringsComplete > 0 ? profile[ringsComplete - 1] : undefined
  return {
    xylemRadius,
    stemRadius,
    phloemWidth,
    ringsComplete,
    lastRingWidth: last ? last.outer - last.inner : 0,
    mitotic,
    phaseCounts,
  }
}
