/**
 * The water half of a substep: rain in at the top, evaporation, gravity
 * drainage, capillary flow with solute diffusion, and uptake by the roots.
 * Solutes travel with draining and capillary water and mostly stay behind when
 * water evaporates or enters a root.
 */

import * as color from '../color'
import * as grid from './grid'
import type { SoilProfileDef } from './profiles'
import { rootSpread, type RootSystemDef } from './roots'
import * as buffers from './scratch'
import * as solution from './solution'
import type { SoilPlant, SoilWeather } from './state'
import type { SoilWork } from './work'

// Bound to locals: under a module transform that reads imports as live properties (Vite's, which the
// tests and benchmarks run on) an import used inside a per-cell loop costs a property read each time.
const { clamp01 } = color
const { cellIndex, CELL_H, CELL_W, SOIL_CELLS, SOIL_COLS, SOIL_ROWS } = grid
const { conc } = solution
const { scratch } = buffers

export const WILT = 0.16 // relative saturation below which roots cannot pull water
export const CELL_MM = CELL_H * 1000 // mm of soil per cell height
export const EVAP = 4 // mm/day potential surface evaporation
export const DEMAND = 7 // mm/day transpiration per m² of canopy for a full-size plant in full sun
export const K_ROOT = 4 // mm/day uptake per unit root density in moist soil
export const DIFF_WATER = 0.7 // 1/day capillary redistribution
export const DIFF_SOLUTE = 0.25 // 1/day solute diffusion
export const CA_UPTAKE = 0.25 // calcium taken per unit water uptake per unit concentration (the rest piles up at the root surface)
const SI_UPTAKE = 0.35 // silica taken up with the transpiration stream (phytoliths)

/** Open pore fraction of every cell, into `scratch.cap` (cement only changes in the chemistry). */
export function openPores(w: SoilWork): void {
  const { cap } = scratch
  const { cementSi, cementCa } = w
  for (let i = 0; i < SOIL_CELLS; i++) cap[i] = Math.max(0.02, 1 - cementSi[i] - cementCa[i])
}

/** Rain fills the top, the overflow cascades down; what doesn't fit runs off. */
export function infiltrate(w: SoilWork, precipitation: number, poreMM: number, dt: number): void {
  const { cap } = scratch
  const { water } = w
  const rain = (precipitation * 24 * dt) / poreMM // in pore fractions
  for (let col = 0; col < SOIL_COLS && rain > 0; col++) {
    let add = rain
    for (let row = 0; row < 4 && add > 0; row++) {
      const i = cellIndex(col, row)
      const room = Math.max(0, cap[i] - water[i])
      const take = Math.min(room, add)
      water[i] += take
      add -= take
    }
  }
}

/** Surface evaporation (solutes stay behind). */
export function evaporate(w: SoilWork, vpd: number, poreMM: number, dt: number): void {
  const { cap } = scratch
  const { water } = w
  for (let col = 0; col < SOIL_COLS; col++) {
    const i = cellIndex(col, 0)
    const e = Math.min(water[i] * 0.5, ((EVAP * vpd * (water[i] / cap[i])) * dt) / poreMM)
    water[i] -= e
    w.sumEvap += e * poreMM
  }
}

/** Gravity drainage, bottom-up so freed space can be refilled. */
export function drain(w: SoilWork, p: SoilProfileDef, poreMM: number, dt: number): void {
  const { cap } = scratch
  const { water, silica, calcium } = w
  const kd = 1 - Math.exp(-p.conductivity * dt)
  for (let row = SOIL_ROWS - 1; row >= 0; row--) {
    for (let col = 0; col < SOIL_COLS; col++) {
      const i = cellIndex(col, row)
      const excess = water[i] - p.fieldCapacity * cap[i]
      if (excess <= 0) continue
      // cemented pores also conduct less
      let q = excess * kd * cap[i]
      const below = row + 1 < SOIL_ROWS ? cellIndex(col, row + 1) : -1
      if (below >= 0) q = Math.min(q, Math.max(0, cap[below] - water[below]))
      if (q <= 0) continue
      const f = q / water[i]
      const qs = silica[i] * f
      const qc = calcium[i] * f
      water[i] -= q
      silica[i] -= qs
      calcium[i] -= qc
      if (below >= 0) {
        water[below] += q
        silica[below] += qs
        calcium[below] += qc
      } else {
        w.sumDrain += q * poreMM
        w.leachedSilica += qs
        w.leachedCalcium += qc
      }
    }
  }
}

/**
 * Capillary flow and solute diffusion across one cell face (Jacobi: reads the
 * water/solute fields and the per-cell `sat` / `cSi` / `cCa` the caller derived
 * from them, accumulates into the `d*` buffers).
 */
function exchangeAcross(a: number, b: number, kw: number, ks: number, water: Float64Array): void {
  const { cap, dw, dsi, dca, sat, cSi, cCa } = scratch
  // water flows down the relative-saturation gradient, carrying solute upwind
  const q = (kw * (sat[a] - sat[b]) * Math.min(cap[a], cap[b])) / 2
  const src = q > 0 ? a : b
  const csi = cSi[src]
  const cca = cCa[src]
  dw[a] -= q
  dw[b] += q
  dsi[a] -= q * csi
  dsi[b] += q * csi
  dca[a] -= q * cca
  dca[b] += q * cca
  // molecular diffusion
  const wm = Math.min(water[a], water[b]) / 2
  const fsi = ks * wm * (cSi[a] - cSi[b])
  const fca = ks * wm * (cCa[a] - cCa[b])
  dsi[a] -= fsi
  dsi[b] += fsi
  dca[a] -= fca
  dca[b] += fca
}

/** Capillary redistribution + solute diffusion (Jacobi). */
export function redistribute(w: SoilWork, dt: number): void {
  const { cap, dw, dsi, dca, sat, cSi, cCa } = scratch
  const { water, silica, calcium } = w
  dw.fill(0)
  dsi.fill(0)
  dca.fill(0)
  for (let i = 0; i < SOIL_CELLS; i++) {
    sat[i] = water[i] / cap[i]
    cSi[i] = conc(silica[i], water[i])
    cCa[i] = conc(calcium[i], water[i])
  }
  const kw = DIFF_WATER * dt
  const ks = DIFF_SOLUTE * dt
  for (let row = 0; row < SOIL_ROWS; row++) {
    for (let col = 0; col < SOIL_COLS; col++) {
      const i = cellIndex(col, row)
      if (col + 1 < SOIL_COLS) exchangeAcross(i, i + 1, kw, ks, water)
      if (row + 1 < SOIL_ROWS) exchangeAcross(i, i + SOIL_COLS, kw, ks, water)
    }
  }
  for (let i = 0; i < SOIL_CELLS; i++) {
    water[i] = Math.max(0, water[i] + dw[i])
    silica[i] = Math.max(0, silica[i] + dsi[i])
    calcium[i] = Math.max(0, calcium[i] + dca[i])
  }
}

/** Root water uptake against the canopy's transpiration demand (solutes mostly excluded). */
export function takeUp(
  w: SoilWork,
  p: SoilProfileDef,
  root: RootSystemDef,
  rootDepth: number,
  weather: SoilWeather,
  plant: SoilPlant,
  vpd: number,
  poreMM: number,
  dt: number,
): void {
  const { cap, pot } = scratch
  const { water, silica, calcium, roots, cellUptake } = w
  // demand over the slice: per-area transpiration × the width the canopy shades
  const size = Math.min(1.6, 0.35 + plant.biomass * 0.6)
  const canopyCols = (2 * rootSpread(root, rootDepth) * Math.min(1, size)) / CELL_W
  const demand = DEMAND * size * clamp01(weather.light) * vpd * canopyCols * (plant.canopy ?? 1)
  let potential = 0
  pot.fill(0)
  const band = (p.fieldCapacity - WILT) || 0.3
  for (let i = 0; i < SOIL_CELLS; i++) {
    if (roots[i] <= 0) continue
    // hydraulic conductivity of drying soil collapses faster than its water content
    const x = clamp01((water[i] / cap[i] - WILT) / band)
    const avail = x > 0 && x < 1 ? x ** 1.5 : x // (0 and 1 are their own powers: wet and dry cells skip the pow)
    pot[i] = roots[i] * K_ROOT * avail
    potential += pot[i]
  }
  w.supply = demand < 1e-3 ? 1 : Math.min(1, potential / demand)
  const actual = Math.min(demand, potential) * dt // mm this substep
  if (actual > 0 && potential > 0) {
    for (let i = 0; i < SOIL_CELLS; i++) {
      if (pot[i] <= 0) continue
      const floor = WILT * cap[i]
      const take = Math.min((actual * pot[i]) / potential / poreMM, Math.max(0, water[i] - floor))
      if (take <= 0) continue
      const cCa = conc(calcium[i], water[i])
      const cSi = conc(silica[i], water[i])
      water[i] -= take
      calcium[i] = Math.max(0, calcium[i] - CA_UPTAKE * take * cCa)
      silica[i] = Math.max(0, silica[i] - SI_UPTAKE * take * cSi)
      w.sumUptake += take * poreMM
      cellUptake[i] += take * poreMM
    }
  }
  w.sumDemand += demand * dt
  w.canopy = canopyCols
}
