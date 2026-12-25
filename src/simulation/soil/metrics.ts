/** Read-only helpers for views and the UI. */

import { clamp01 } from '../color'
import { CELL_H, SOIL_CELLS, SOIL_COLS } from './grid'
import { calciteSolubility, conc, rhizospherePco2, silicaSolubility } from './solution'
import type { SoilMineral } from './profiles'
import type { SoilNodule, SoilState } from './state'

/** Relative saturation (0–1) of the open pore space. */
export function cellMoisture(s: SoilState, i: number): number {
  return clamp01(s.water[i] / Math.max(0.02, 1 - s.cementSilica[i] - s.cementCalcite[i]))
}

/** Saturation index S = c / c_eq of a cell for one mineral (activity = current). */
export function cellSaturation(s: SoilState, i: number, mineral: SoilMineral, activity = 1): number {
  const w = s.water[i]
  if (mineral === 'silica') return conc(s.silica[i], w) / silicaSolubility(s.temperature)
  return conc(s.calcium[i], w) / calciteSolubility(s.temperature, rhizospherePco2(s.roots[i], activity))
}

export interface SoilMetrics {
  rootZoneMoisture: number // root-weighted relative saturation
  silicaS: number // root-weighted saturation index
  calciteS: number
  maxCement: number
  cementDepth: number | null // shallowest depth (m) where cement exceeds 25%
  nodules: { silica: number; calcite: number }
  largest: SoilNodule | null
}

export function soilMetrics(s: SoilState, activity = 1): SoilMetrics {
  let rSum = 0
  let m = 0
  let si = 0
  let ca = 0
  let maxCement = 0
  let cementDepth: number | null = null
  for (let i = 0; i < SOIL_CELLS; i++) {
    const c = s.cementSilica[i] + s.cementCalcite[i]
    maxCement = Math.max(maxCement, c)
    if (c > 0.25) {
      const z = Math.floor(i / SOIL_COLS) * CELL_H
      cementDepth = cementDepth === null ? z : Math.min(cementDepth, z)
    }
    const R = s.roots[i]
    if (R <= 0) continue
    rSum += R
    m += R * cellMoisture(s, i)
    si += R * cellSaturation(s, i, 'silica', activity)
    ca += R * cellSaturation(s, i, 'calcite', activity)
  }
  let largest: SoilNodule | null = null
  const count = { silica: 0, calcite: 0 }
  for (const n of s.nodules) {
    count[n.mineral]++
    if (!largest || n.radius > largest.radius) largest = n
  }
  return {
    rootZoneMoisture: rSum > 0 ? m / rSum : 0,
    silicaS: rSum > 0 ? si / rSum : 0,
    calciteS: rSum > 0 ? ca / rSum : 0,
    maxCement,
    cementDepth,
    nodules: count,
    largest,
  }
}

/** Largest silica nodule big enough to call a geode, if any. */
export function largestGeode(s: SoilState): SoilNodule | null {
  let best: SoilNodule | null = null
  for (const n of s.nodules) if (n.mineral === 'silica' && n.radius > 10 && (!best || n.radius > best.radius)) best = n
  return best
}
