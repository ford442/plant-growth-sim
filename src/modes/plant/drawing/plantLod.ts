import type { LodTier } from '../../../rendering/lod/adaptiveLod'

/**
 * What each LOD tier means for a plant (pure). The tier only changes how much of the plant
 * is *drawn*; nothing here is ever read by the simulation or the GLB export.
 */
export interface PlantLodConfig {
  /** A twig whose projected radius is under this many pixels is left out. */
  twigPx: number
  /** Leaves shorter than this many pixels are folded into fewer, larger cards. */
  leafPx: number
  /** The most leaves one card may stand for (a power of two, at most {@link MAX_FOLD}). */
  maxFold: number
}

export const MAX_FOLD = 16

export const PLANT_LOD: Record<LodTier, PlantLodConfig> = {
  low: { twigPx: 1, leafPx: 14, maxFold: 16 },
  medium: { twigPx: 0.7, leafPx: 10, maxFold: 8 },
  high: { twigPx: 0.5, leafPx: 7, maxFold: 4 },
  ultra: { twigPx: 0.25, leafPx: 3, maxFold: 2 },
}

export const DEFAULT_PLANT_TIER: LodTier = 'high'

/**
 * Distance is quantised into half-octave levels, so a slow zoom rewrites the instance
 * buffers a few times instead of every frame. A level is only left once the distance is
 * clearly past its edge, so wind sway cannot make a bough flicker between two.
 */
const LEVELS_PER_OCTAVE = 2
const HYSTERESIS = 0.7

/** Level for `unitsPerPixel` (plant units one pixel covers at the cluster), given the one it holds (NaN for none). */
export function lodLevel(unitsPerPixel: number, held: number): number {
  const x = Math.log2(Math.max(1e-9, unitsPerPixel)) * LEVELS_PER_OCTAVE
  return Math.abs(x - held) < HYSTERESIS ? held : Math.round(x)
}

/** Plant units per pixel a level stands for. */
export const levelUnits = (level: number): number => Math.pow(2, level / LEVELS_PER_OCTAVE)

/** How many leaves one card stands for when a leaf is `leafPx` pixels long: 1, 2, 4… */
export function leafFold(leafPx: number, cfg: PlantLodConfig): number {
  let fold = 1
  // folding k leaves makes the card √k longer (the same area of foliage)
  while (fold < cfg.maxFold && leafPx * Math.sqrt(fold) < cfg.leafPx) fold *= 2
  return fold
}
