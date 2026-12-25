/**
 * Phenology (pure): what time of its year a plant thinks it is.
 *
 *   dormant ─chill, then warmth─► budbreak ─► vegetative ◄─► flowering
 *      ▲                                          │              │ (annual)
 *      └────────── leaves shed ── senescing ◄─────┴──────────────┘ ──► dead
 *
 * One small state machine for every species; what differs is data ({@link PhenologySpec}, a
 * field of `SPECIES_PHYSIOLOGY`). A deciduous plant goes round it once a year. An evergreen
 * stays vegetative and only flowers. An annual flowers, withers and dies.
 *
 * The signals are the ones plants use: accumulated warmth (growing-degree days), accumulated
 * cold (chilling), and the length of the day. It is stepped by `stepPhysiology` on the plant
 * clock, and only while a climate runs: under manual weather every plant is {@link IN_LEAF},
 * which changes nothing about how it grows.
 */
import { clamp01, smoothstep } from './color'
import type { SeasonInput } from './climate'

export const PHENO_STAGES = ['dormant', 'budbreak', 'vegetative', 'flowering', 'senescing', 'dead'] as const
export type PhenoStage = (typeof PHENO_STAGES)[number]

export interface PhenologyState {
  stage: PhenoStage
  /** Growing-degree days: since the chilling was met while dormant, since budbreak after it. */
  gdd: number
  /** Days of cold counted this dormancy. */
  chill: number
  /** How far the leaves have unfolded, 0–1. */
  leaf: number
  /** How far they have turned, 0 (green) – 1. */
  senescence: number
  /** Fraction of them that has fallen. */
  shed: number
  /** Progress through the bloom, 0 (bud) – 1 (over); it keeps its last value until the next one. */
  flower: number
  /** Has it bloomed this year? */
  flowered: boolean
}

export interface FloweringSpec {
  /** Long-day plants bloom once the day is longer than `criticalHours`, short-day ones once it is shorter. */
  trigger: 'long-day' | 'short-day' | 'neutral'
  criticalHours: number
  /** Growing-degree days it must have grown for first. */
  minGdd: number
  /** Days from the first bud to the last petal. */
  days: number
}

export interface PhenologySpec {
  habit: 'deciduous' | 'evergreen' | 'annual'
  /** Temperature above which warmth counts, °C. */
  baseTemperature: number
  /** Days below {@link CHILL_BELOW} needed before warmth can wake it, and the degree days that then do. */
  chillDays: number
  budbreakGdd: number
  /** Days the canopy takes to unfold in warm weather. */
  leafOutDays: number
  /** Null: it does not flower (ferns), or not in anyone's lifetime (bamboo). */
  flowering: FloweringSpec | null
  /** Null: it keeps its leaves. */
  senescence: {
    /** Leaves start to turn when the days are shortening and shorter than this, hours. */
    photoperiodBelow: number
    /** Days to turn in cold weather; about twice that when it stays warm. */
    days: number
    /** Days to drop them all, once most have turned. */
    dropDays: number
    /** Fraction that ends up on the ground; the rest hang on, withered. */
    dropped: number
  } | null
}

/** Cold enough to count as chilling, °C. (Mild Mediterranean nights count; a frost is not needed.) */
export const CHILL_BELOW = 10

/** A plant in full leaf, as every plant is without seasons. */
export const IN_LEAF: PhenologyState = Object.freeze({
  stage: 'vegetative',
  gdd: 0,
  chill: 0,
  leaf: 1,
  senescence: 0,
  shed: 0,
  flower: 0,
  flowered: false,
})

/** A leafless seedling that has had its winter and is waiting for warmth (it has no old leaves to shed). */
const OVERWINTERED: PhenologyState = Object.freeze({
  stage: 'dormant',
  gdd: 0,
  chill: Infinity,
  leaf: 0,
  senescence: 0,
  shed: 0,
  flower: 0,
  flowered: false,
})

/** Daily mean below which a deciduous plant put in the ground is bare, °C. */
const BARE_BELOW = 10

/** A newly planted individual: bare if it is deciduous and the season is cold, otherwise in leaf. */
export function plantedPhenology(spec: PhenologySpec, season: SeasonInput | null): PhenologyState {
  if (!season || spec.habit !== 'deciduous' || season.normal >= BARE_BELOW) return IN_LEAF
  return { ...OVERWINTERED, chill: spec.chillDays }
}

function mayFlower(f: FloweringSpec, photoperiod: number): boolean {
  if (f.trigger === 'neutral') return true
  return f.trigger === 'long-day' ? photoperiod >= f.criticalHours : photoperiod <= f.criticalHours
}

/** One step of `days`. Pure; a dead plant is returned as it is. */
export function stepPhenology(
  s: PhenologyState,
  spec: PhenologySpec,
  season: SeasonInput,
  temperature: number,
  days: number,
): PhenologyState {
  const warmth = Math.max(0, temperature - spec.baseTemperature)
  switch (s.stage) {
    case 'dead':
      return s

    case 'dormant': {
      if (s.chill < spec.chillDays) return temperature < CHILL_BELOW ? { ...s, chill: s.chill + days } : s
      const gdd = s.gdd + warmth * days
      if (gdd < spec.budbreakGdd) return { ...s, gdd }
      return { ...IN_LEAF, stage: 'budbreak', leaf: 0 }
    }

    case 'budbreak': {
      const leaf = Math.min(1, s.leaf + (days / spec.leafOutDays) * (0.25 + 0.75 * clamp01(warmth / 10)))
      return { ...s, leaf, gdd: s.gdd + warmth * days, stage: leaf >= 1 ? 'vegetative' : 'budbreak' }
    }

    case 'vegetative': {
      const gdd = s.gdd + warmth * days
      const bloom = spec.flowering
      const open = bloom !== null && mayFlower(bloom, season.photoperiod)
      if (bloom && open && !s.flowered && gdd >= bloom.minGdd) return { ...s, gdd, stage: 'flowering', flower: 0 }
      const fall = spec.senescence
      if (fall && season.shortening && season.photoperiod < fall.photoperiodBelow) return { ...s, gdd, stage: 'senescing' }
      // the season for flowering has passed: the next one is a new bloom
      return { ...s, gdd, flowered: s.flowered && (open || spec.habit === 'annual') }
    }

    case 'flowering': {
      if (!spec.flowering) return { ...s, stage: 'vegetative' }
      const flower = Math.min(1, s.flower + days / spec.flowering.days)
      if (flower < 1) return { ...s, flower }
      return { ...s, flower, flowered: true, stage: spec.habit === 'annual' ? 'senescing' : 'vegetative' }
    }

    case 'senescing': {
      const fall = spec.senescence
      if (!fall) return { ...s, stage: 'vegetative', senescence: 0, shed: 0 }
      const cold = 1 - smoothstep(4, 16, temperature)
      const senescence = Math.min(1, s.senescence + (days / fall.days) * (0.45 + 0.55 * cold))
      const shed = Math.min(fall.dropped, s.shed + (days / fall.dropDays) * smoothstep(0.4, 0.85, senescence))
      if (senescence < 1 || shed < fall.dropped) return { ...s, senescence, shed }
      if (spec.habit === 'annual') return { ...s, senescence, shed, stage: 'dead' }
      return { ...s, senescence, shed, stage: 'dormant', leaf: 0, gdd: 0, chill: 0 }
    }
  }
}

/** The limit the season puts on growth, 0–1. Exactly 1 in full leaf. */
export function seasonalGrowth(s: PhenologyState): number {
  switch (s.stage) {
    case 'dormant':
    case 'dead':
      return 0
    case 'budbreak':
      return 0.2 + 0.8 * s.leaf
    case 'senescing':
      return 1 - s.senescence
    default:
      return 1
  }
}

/** Working leaf area, 0–1: what the plant transpires with. Exactly 1 in full leaf. */
export function leafArea(s: PhenologyState): number {
  if (s.stage === 'dead') return 0
  return s.leaf * (1 - s.shed) * (1 - 0.8 * s.senescence)
}
