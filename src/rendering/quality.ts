/**
 * Render quality tiers (pure): what a device gets to draw with when it cannot keep up.
 * `high` is the app's full picture and where it starts; the two below give up resolution, shadow
 * detail and geometry. `ultra` is asked for (the Renderer panel, `?quality=ultra`), never walked
 * into: what it costs has not been measured on a GPU (`docs/design/rendering-pipeline.md` §5).
 * Separate from the LOD ladder (`lod/adaptiveLod.ts`), which decides what is too small to see: the
 * two share its hysteresis but not their targets. Like it, a tier only changes how much is *drawn*,
 * never simulation state.
 */
import type { PlantDetail } from '../modes/plant/drawing/PlantLayers'
import { KEY_LIGHT_SHADOW } from './createRenderer'

export type QualityTier = 'low' | 'medium' | 'high' | 'ultra'

/** Cheapest first. */
export const QUALITY_TIERS: readonly QualityTier[] = ['low', 'medium', 'high', 'ultra']

/** The tiers the governor moves in: up to `high`, or to `ultra` once somebody asked for it. */
export const governedTiers = (ultra: boolean): readonly QualityTier[] => (ultra ? QUALITY_TIERS : QUALITY_TIERS.slice(0, -1))

export const DEFAULT_QUALITY: QualityTier = 'high'

/**
 * The frame rate the governor holds (it steps down below this − 10 and up above this + 5).
 * The upper edge has to sit under 60: a display capped there never measures more. It is also
 * below the LOD ladder's target, so thinning out what is too small to see is tried first.
 */
export const QUALITY_TARGET_FPS = 53

export interface QualitySettings {
  /** Most device pixels per CSS pixel; the Canvas uses `[1, maxDpr]`. */
  maxDpr: number
  /** Side of the key light's shadow map, texels. */
  shadowMapSize: number
  /** Plants receive the key light's shadow as well as casting it: a lookup for every lit pixel of a plant. */
  plantShadows: boolean
  /** How far the sky's light may move (`skyDistance`) before its environment map is baked again. */
  skyStep: number
  /** Veins, light coming through and a wet sheen on every leaf pixel; without it the whole leaf is tinted as one. */
  leafDetail: boolean
  /** Relief and reflections on the ground, and grass and moss on it; without, the picture of the soil alone. */
  groundDetail: boolean
  /** Share of a view's branch sides and leaf-blade rows that are kept. */
  branchSides: number
  leafRows: number
  /**
   * Times a traced ray may bounce inside a cut stone before it is let go. 0: no tracing, the
   * stone is drawn with the plain physical material.
   */
  gemBounces: number
  /** Samples a pixel of the ambient occlusion takes (`post/`). 0: none. */
  aoSamples: number
  /** Light spills from what glows, in the views that have such things. */
  bloom: boolean
}

export const QUALITY: Record<QualityTier, QualitySettings> = {
  low: { maxDpr: 1, shadowMapSize: 512, plantShadows: false, skyStep: 0.25, leafDetail: false, groundDetail: false, branchSides: 0.5, leafRows: 0.5, gemBounces: 0, aoSamples: 0, bloom: false },
  medium: { maxDpr: 1.25, shadowMapSize: 768, plantShadows: false, skyStep: 0.15, leafDetail: true, groundDetail: true, branchSides: 0.7, leafRows: 0.75, gemBounces: 3, aoSamples: 7, bloom: true },
  high: { maxDpr: 1.5, shadowMapSize: KEY_LIGHT_SHADOW.mapSize[0], plantShadows: false, skyStep: 0.1, leafDetail: true, groundDetail: true, branchSides: 1, leafRows: 1, gemBounces: 6, aoSamples: 13, bloom: true },
  ultra: { maxDpr: 2, shadowMapSize: 2048, plantShadows: true, skyStep: 0.1, leafDetail: true, groundDetail: true, branchSides: 1, leafRows: 1, gemBounces: 6, aoSamples: 23, bloom: true },
}

/**
 * Most pixels a sleeping scene is drawn with. Four samples of colour and depth each make 32 bytes
 * of one, so this is a quarter of a gigabyte: a 4K window at 2× must not ask for a whole one.
 */
export const MAX_STILL_PIXELS = 8e6

/**
 * Upper end of the Canvas's `dpr`: the tier's limit while frames are coming, and the screen's own
 * ratio for the one frame a paused scene goes to sleep on (`renderDemand.ts`). `cssPixels` is the
 * size of the window, which the view is inside of.
 */
export function canvasDpr(maxDpr: number, asleep: boolean, deviceDpr: number, cssPixels: number): number {
  if (!asleep) return maxDpr
  return Math.max(maxDpr, Math.min(deviceDpr, Math.sqrt(MAX_STILL_PIXELS / Math.max(1, cssPixels))))
}

/** The tier the page URL pins (`?quality=low|medium|high|ultra`), or null. */
export function qualityFromSearch(search: string): QualityTier | null {
  const q = new URLSearchParams(search).get('quality')
  return QUALITY_TIERS.includes(q as QualityTier) ? (q as QualityTier) : null
}

const reduced = new WeakMap<PlantDetail, Partial<Record<QualityTier, PlantDetail>>>()

/**
 * A view's plant detail at a tier. The same object comes back for the same pair (and `detail`
 * itself from `high` up), so a memo keyed on it only rebuilds when something changed.
 */
export function qualityDetail(detail: PlantDetail, tier: QualityTier): PlantDetail {
  if (QUALITY[tier].branchSides === 1 && QUALITY[tier].leafRows === 1) return detail
  let byTier = reduced.get(detail)
  if (!byTier) reduced.set(detail, (byTier = {}))
  const { branchSides, leafRows } = QUALITY[tier]
  return (byTier[tier] ??= {
    branchSides: Math.max(4, Math.round(detail.branchSides * branchSides)),
    leafRows: Math.max(2, Math.round(detail.leafRows * leafRows)),
  })
}
