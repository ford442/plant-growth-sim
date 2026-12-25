/**
 * A soil geode's own story as formation conditions for the gem model (pure), so the lining that
 * Gem mode grows starts from the nodule it lines.
 */
import { GEMSTONE_PRESETS, GEOLOGY_RANGES, type GeologyState } from '../GemstonePresets'
import { clamp01 } from '../color'
import { cellZ } from './grid'
import { weatheringRate } from './minerals'
import { NODULE_SEED_RADIUS } from './nodules'
import { SOIL_PROFILES, type SoilProfileId } from './profiles'
import { MINERALS } from './solution'
import type { SoilNodule, SoilState } from './state'

/** A soil at this temperature gives amethyst's usual growth temperature. */
const REFERENCE_SOIL_T = 20
/** Degrees of lining fluid per degree of soil: see {@link geodeGeology}. */
const FLUID_PER_SOIL_DEGREE = 3
/** Below this the lining would take months to show. */
const MIN_LINING_S = 1.08
/** Pressure of a metre of wet soil, kbar. */
const KBAR_PER_METRE = 1.8e-4

/**
 * The steady silica saturation that would have grown this nodule to its size in its lifetime: the
 * nodule's growth law (`growthLaw`) solved for σ at its mean growth rate. It is what the root zone
 * did to the nodule on average over every wet and dry spell, not what the water reads today.
 */
export function meanSilicaSaturation(soil: Pick<SoilState, 't' | 'temperature'>, nodule: Pick<SoilNodule, 'radius' | 'bornAt'>): number {
  const { growth, sigmaCrit } = MINERALS.silica
  const age = soil.t - nodule.bornAt
  if (age <= 0) return 1
  const rate = Math.max(0, nodule.radius - NODULE_SEED_RADIUS) / age // mm/day
  const g = rate / (growth * weatheringRate(soil.temperature))
  // g = σ²(1 + σc) / (σc + σ)
  const a = 1 + sigmaCrit
  return 1 + (g + Math.sqrt(g * g + 4 * a * g * sigmaCrit)) / (2 * a)
}

/**
 * Conditions for the amethyst lining this nodule:
 *
 *  - saturation  the nodule's mean silica saturation, so a nodule that shot up in a silica flood
 *                gets a fast-grown, included lining and a slow one a clear one
 *  - temperature the soil's own, mapped onto the hydrothermal range Gem mode works in (quartz does
 *                not grow at 20 °C at a watchable rate): 3 °C for every soil degree either side of
 *                20 °C = amethyst's usual temperature. A hot soil bleaches the violet
 *  - impurity    iron, which comes out of the same glass as the silica: fast-weathering ash gives most
 *  - pressure    the weight of the soil on top
 */
export function geodeGeology(soil: SoilState, nodule: SoilNodule, profile: SoilProfileId): GeologyState {
  const { temperature } = GEMSTONE_PRESETS.amethyst.defaults
  const w = SOIL_PROFILES[profile].silicaWeathering
  const clamp = (v: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, v))
  return {
    temperature: clamp(temperature + FLUID_PER_SOIL_DEGREE * (soil.temperature - REFERENCE_SOIL_T), GEOLOGY_RANGES.temperature),
    pressure: clamp(cellZ(nodule.row) * KBAR_PER_METRE, GEOLOGY_RANGES.pressure),
    saturation: clamp(meanSilicaSaturation(soil, nodule), { min: MIN_LINING_S, max: GEOLOGY_RANGES.saturation.max }),
    impurity: clamp01(0.15 + (0.65 * w) / (w + 0.3)),
  }
}
