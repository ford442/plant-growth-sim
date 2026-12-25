/**
 * The pore-water chemistry both the minerals pass and the nodules read:
 * solubilities, concentrations and each mineral's kinetic constants.
 */

import type { SoilMineral } from './profiles'

const PCO2_ROOT = 3 // rhizosphere pCO₂ boost (× root density × activity)

/** Amorphous-silica solubility relative to 20 °C (rises ~2× by 47 °C). */
export function silicaSolubility(tC: number): number {
  return Math.exp(0.026 * (tC - 20))
}

/**
 * Calcite solubility relative to 20 °C and background soil air: c_eq ∝ pCO₂^⅓
 * (carbonic-acid equilibrium) and is retrograde in temperature.
 */
export function calciteSolubility(tC: number, pco2: number): number {
  return Math.cbrt(Math.max(0.05, pco2)) * Math.exp(-0.012 * (tC - 20))
}

/** Soil pCO₂ relative to root-free soil air: root (and microbial) respiration. */
export function rhizospherePco2(rootDensity: number, activity: number): number {
  return 1 + PCO2_ROOT * rootDensity * activity
}

export interface MineralDef {
  /** Roots' nucleation template factor (1 + k·R). */
  rootTemplate: number
  j0: number // nuclei / cell / day
  barrier: number // B in exp(−B / ln²S)
  sigmaCrit: number // BCF crossover for nodule growth
  growth: number // mm/day at σ = 1
  cementS: number // saturation above which grain coatings start to cement the pores
  cementRate: number // 1/day: fraction of the excess that cements per day
}

export const MINERALS: Record<SoilMineral, MineralDef> = {
  silica: { rootTemplate: 4, j0: 0.015, barrier: 0.08, sigmaCrit: 0.4, growth: 1.6, cementS: 1.18, cementRate: 0.25 },
  calcite: { rootTemplate: 6, j0: 0.015, barrier: 0.005, sigmaCrit: 0.25, growth: 2.2, cementS: 1.06, cementRate: 0.5 },
}

/** Concentration of an amount in a water fraction (guards dry cells). */
export const conc = (amount: number, water: number) => amount / Math.max(water, 1e-3)
