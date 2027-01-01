/**
 * Why is the focused plant growing the way it is? One to three short sentences, built from what the
 * model already computes: `growthFactors` says which factor binds, the soil says what the roots can
 * supply. Pure.
 */
import { m } from '../i18n'
import { shutReasons } from './leaf'
import type { PhenologyState } from '../simulation/phenology'
import { IN_LEAF } from '../simulation/phenology'
import {
  LIMIT_THRESHOLD,
  growthFactors,
  leafState,
  settledStomata,
  type GrowthFactors,
  type LimitingFactor,
  type PhysiologyWeather,
  type SpeciesPhysiology,
} from '../simulation/physiology'
import type { SpeciesId } from '../simulation/species'

/** What is read off the plant. `SimState` satisfies it once `physiology`, `share` and `seasons` are added. */
export interface PlantExplainState {
  species: SpeciesId
  /** The plant's own numbers (`phenotype.ts`). */
  physiology: SpeciesPhysiology
  waterStatus: number
  nutrientStatus: number
  phenology?: PhenologyState
  soil: { supply: number }
  /** Share of the sky's light its neighbours let through (1 without an ecosystem). */
  share?: number
  /** A climate is running, so the weather sliders are not in charge. */
  seasons?: boolean
}

const pct = (v: number) => Math.round(v * 100)
const round = (v: number) => Math.round(v * 10) / 10

const THIRST: ReadonlySet<LimitingFactor> = new Set(['drought', 'stomatal'])

/** The factors other than `binding`, weakest first, that also cost more than a tenth. */
function secondFactor(f: GrowthFactors, binding: LimitingFactor, cold: boolean): { factor: Exclude<LimitingFactor, 'none'>; value: number } | null {
  const rest: { factor: Exclude<LimitingFactor, 'none'>; value: number }[] = [
    { factor: cold ? 'cold' : 'heat', value: f.temperature },
    { factor: 'dark', value: f.light },
    { factor: 'drought', value: f.water },
    { factor: 'stomatal', value: f.stomatal },
    { factor: 'wind', value: f.wind },
    { factor: 'nutrient', value: f.nutrient },
    { factor: 'dormant', value: f.season },
  ]
  let best: (typeof rest)[number] | null = null
  // short of water and shut to save water are one story, told once
  const same = (a: LimitingFactor, b: LimitingFactor) => a === b || (THIRST.has(a) && THIRST.has(b))
  for (const r of rest) if (!same(r.factor, binding) && r.value < LIMIT_THRESHOLD && (!best || r.value < best.value)) best = r
  return best
}

export function explainPlant(state: PlantExplainState, weather: PhysiologyWeather): string[] {
  const t = m.explain.plant
  const p = state.physiology
  const name = t.name[state.species]
  const share = state.share ?? 1
  const phenology = state.phenology ?? IN_LEAF
  const felt = share < 1 ? { ...weather, light: weather.light * share } : weather
  const stomata = settledStomata(p, felt, state.waterStatus)
  const f = growthFactors(p, felt, state.waterStatus, state.nutrientStatus, phenology, stomata)

  if (phenology.stage === 'dead') return [t.dead(name)]
  if (f.limiting === 'dormant' && f.season === 0) return [t.dormant(name), t.advice.dormant]
  if (f.limiting === 'none') return [t.unhindered(name, pct(f.rate))]

  const out: string[] = []
  switch (f.limiting) {
    case 'cold':
      out.push(f.temperature === 0 ? t.tooCold(round(felt.temperature), p.tMin, name) : t.cold(round(felt.temperature), p.tOpt, name))
      break
    case 'heat':
      out.push(f.temperature === 0 ? t.tooHot(round(felt.temperature), p.tMax, name) : t.heat(round(felt.temperature), p.tOpt, name))
      break
    case 'dark':
      out.push(t.dark(pct(felt.light), pct(p.lightSaturation)))
      if (share < 1) out.push(t.shaded(pct(share)))
      break
    case 'drought':
      if (state.soil.supply >= LIMIT_THRESHOLD) out.push(t.rehydrating(pct(state.waterStatus)))
      else out.push(t.drought(pct(state.soil.supply)))
      if (f.stomatal < LIMIT_THRESHOLD) out.push(t.saving(pct(stomata)))
      break
    case 'stomatal':
      out.push(t.stomatal(pct(stomata), shutReasons(leafState(p, felt, state.waterStatus, stomata), state.waterStatus, state.soil.supply), f.light >= LIMIT_THRESHOLD))
      break
    case 'wind':
      out.push(t.wind(String(round(felt.wind)), pct(1 - f.wind)))
      break
    case 'nutrient':
      out.push(t.nutrient(pct(state.nutrientStatus)))
      break
    case 'dormant':
      out.push(t.season(t.stage[phenology.stage]))
      break
  }

  const other = secondFactor(f, f.limiting, felt.temperature < p.tOpt)
  if (other && out.length < 2) out.push(t.also(t.factor[other.factor], pct(other.value)))

  const fromWeather = f.limiting !== 'nutrient' && f.limiting !== 'dormant'
  // shade is the neighbours' doing, not the sliders'
  if (!(f.limiting === 'dark' && share < 1)) out.push(state.seasons && fromWeather ? t.manualFirst : f.limiting === 'stomatal' && state.soil.supply < LIMIT_THRESHOLD ? t.advice.drought : t.advice[f.limiting])
  return out.slice(0, 3)
}
