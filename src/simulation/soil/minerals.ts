/**
 * Silica and calcium carbonate in the pore water: solubility, exchange with
 * clay and humus, dissolution of parent material and cement, and cementation.
 * Nodules (`nodules.ts`) are visited cell by cell from here, mineral by mineral,
 * which fixes the order of their random draws.
 */

import { smoothstep } from '../color'
import * as grid from './grid'
import * as nodules from './nodules'
import { SOIL_PROFILE_IDS, SOIL_PROFILES, type SoilMineral, type SoilProfileDef, type SoilProfileId } from './profiles'
import * as buffers from './scratch'
import * as solution from './solution'
import type { SoilPlant } from './state'
import type { SoilWork } from './work'

// Bound to locals: under a module transform that reads imports as live properties (Vite's, which the
// tests and benchmarks run on) an import used inside a per-cell loop costs a property read each time.
const { cellZ, SOIL_CELLS, SOIL_COLS, SOIL_ROWS } = grid
const { stepNodule } = nodules
const { scratch } = buffers
const { conc, MINERALS, rhizospherePco2, silicaSolubility } = solution

const EXCHANGE_RATE = 1.5 // 1/day solution ↔ exchange pool
const ROOT_ACID = 2 // silicate weathering boost from root exudates (× root density)
export const CEMENT_PER_UNIT = 0.45 // pore fraction filled per unit of precipitated solute
const MAX_CEMENT = 0.92
const CEMENT_DISSOLVE = 0.006 // pore fraction/day of cement redissolved at S = 0 (cements are durable)

export const weatheringRate = (tC: number) => Math.exp(0.06 * (tC - 20)) // Q10 ≈ 1.8

/** The two minerals in the order the chemistry visits them (and draws random numbers). */
const MINERAL_ORDER: readonly SoilMineral[] = ['silica', 'calcite']

/** Weatherable parent fraction (0–1) at a depth (m). */
export function parentFraction(p: SoilProfileDef, z: number): number {
  return p.surfaceParent + (1 - p.surfaceParent) * smoothstep(p.parentTop - 0.2, p.parentTop + 0.4, z)
}

/** Weatherable parent fraction per row, per profile: depends on nothing that changes. */
const PARENT_BY_ROW: Record<SoilProfileId, Float64Array> = (() => {
  const table = {} as Record<SoilProfileId, Float64Array>
  for (const id of SOIL_PROFILE_IDS) {
    const rows = new Float64Array(SOIL_ROWS)
    for (let row = 0; row < SOIL_ROWS; row++) rows[row] = parentFraction(SOIL_PROFILES[id], cellZ(row))
    table[id] = rows
  }
  return table
})()

/**
 * One substep of chemistry and precipitation in every wet cell. `bornAt` is the
 * soil age a nodule nucleated now is stamped with.
 */
export function react(w: SoilWork, p: SoilProfileDef, plant: SoilPlant, dt: number, bornAt: number): void {
  const { pco2 } = scratch
  const { water, silica, calcium, exchange, cementSi, cementCa, roots } = w
  const parentRows = PARENT_BY_ROW[p.id]
  const kx = 1 - Math.exp(-EXCHANGE_RATE * dt)
  const wr = weatheringRate(w.temperature)
  const ceqSi = silicaSolubility(w.temperature)
  const calciteTemp = Math.exp(-0.012 * (w.temperature - 20)) // calciteSolubility's temperature factor
  const dissolveK = 1 - Math.exp(-4 * dt) // share of the undersaturation a cell can dissolve this substep
  for (let i = 0; i < SOIL_CELLS; i++) {
    const row = Math.floor(i / SOIL_COLS)
    const R = roots[i]
    const wet = water[i]
    pco2[i] = rhizospherePco2(R, plant.activity)
    if (wet < 1e-3) continue
    // (root-free soil air has pCO₂ = 1 and cbrt(1) = 1, so the cube root is only paid where roots are)
    const ceqCa = R > 0 ? Math.cbrt(Math.max(0.05, pco2[i])) * calciteTemp : calciteTemp

    // exchangeable calcium buffers the solution: the pool holds `exchange`
    // times what a soil at field capacity holds in solution at the same concentration
    {
      const total = calcium[i] + exchange[i]
      const cStar = total / (wet + p.exchange * p.fieldCapacity)
      const f = (cStar * wet - calcium[i]) * kx
      exchange[i] -= f
      calcium[i] += f
    }

    const parent = parentRows[row]
    for (let m = 0; m < 2; m++) {
      const mineral = MINERAL_ORDER[m]
      const amount = m === 0 ? silica : calcium
      const cement = m === 0 ? cementSi : cementCa
      const ceq = m === 0 ? ceqSi : ceqCa
      const S = conc(amount[i], wet) / ceq
      const md = MINERALS[mineral]
      if (S < 1) {
        // dissolve earlier cement first, then parent material (root exudates attack silicates)
        let room = (ceq * wet - amount[i]) * dissolveK
        const back = Math.min(cement[i], CEMENT_DISSOLVE * wr * (1 - S) * dt, room * CEMENT_PER_UNIT)
        cement[i] -= back
        amount[i] += back / CEMENT_PER_UNIT
        room -= back / CEMENT_PER_UNIT
        const k = m === 0 ? p.silicaWeathering * (1 + ROOT_ACID * R) : p.calciteWeathering
        amount[i] += Math.max(0, Math.min(room, k * parent * wr * (1 - S) * ceq * wet * dt))
      } else if (S > md.cementS) {
        const excess = (S - md.cementS) * ceq * wet
        const prec = excess * (1 - Math.exp(-md.cementRate * dt))
        const room = (MAX_CEMENT - cementSi[i] - cementCa[i]) / CEMENT_PER_UNIT
        const take = Math.max(0, Math.min(prec, room))
        amount[i] -= take
        cement[i] += take * CEMENT_PER_UNIT
      }

      stepNodule(w, i, row, mineral, amount, wet, ceq, R, wr, dt, bornAt)
    }
    // cement squeezes water out of the pores it fills
    water[i] = Math.min(water[i], Math.max(0.02, 1 - cementSi[i] - cementCa[i]))
  }
}
