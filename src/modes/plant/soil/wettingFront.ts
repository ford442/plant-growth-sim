import { CELL_H, SOIL_COLS, SOIL_ROWS, cellIndex, cellMoisture, type SoilState } from '../../../simulation/SoilField'

/**
 * Where the last rain has got to (pure, no three.js).
 *
 * After a storm the soil is wetter above than just below, and the lower edge of that wet band
 * travels down the slice as the water drains. This reads that edge out of the simulated water
 * field, column by column; it has no model of its own. Without rain the profile only gets
 * wetter with depth, so there is no front.
 */
export interface WettingFront {
  /** Depth of the front in each column, m. Meaningful where `strength` is above 0. */
  depth: Float32Array
  /** How sharp it is, 0–1: the step in moisture across it, 1 for a soaking storm. */
  strength: Float32Array
}

export const createWettingFront = (): WettingFront => ({ depth: new Float32Array(SOIL_COLS), strength: new Float32Array(SOIL_COLS) })

/** A step in moisture smaller than this (as a share of pore space) is not a front. */
const FAINT = 0.008
/** …and one this big is as strong as it is drawn. */
const FULL = 0.07

/** Read the front from `s` into `out`. Allocation-free. */
export function readWettingFront(s: SoilState, out: WettingFront): WettingFront {
  for (let col = 0; col < SOIL_COLS; col++) {
    // the row that stands highest above anything below it: the crest of the wet band
    let crest = -1
    let step = 0
    let driest = Infinity
    let low = Infinity
    for (let row = SOIL_ROWS - 1; row >= 0; row--) {
      const m = cellMoisture(s, cellIndex(col, row))
      if (m - driest > step) {
        step = m - driest
        crest = row
        low = driest
      }
      if (m < driest) driest = m
    }
    if (crest < 0 || step < FAINT) {
      out.strength[col] = 0
      continue
    }
    // its leading edge: half way down the step
    const edge = low + step / 2
    let row = crest
    let above = cellMoisture(s, cellIndex(col, row))
    let below = above
    while (row + 1 < SOIL_ROWS) {
      below = cellMoisture(s, cellIndex(col, row + 1))
      if (below < edge) break
      above = below
      row++
    }
    const t = above > below ? Math.min(1, (above - edge) / (above - below)) : 1
    out.depth[col] = (row + 0.5 + t) * CELL_H
    out.strength[col] = Math.min(1, (step - FAINT) / (FULL - FAINT))
  }
  return out
}
