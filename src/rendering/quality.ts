/**
 * Render quality tiers (pure): what a device gets to draw with when it cannot keep up.
 * `high` is the app's full picture; the two below give up resolution, shadow detail and
 * geometry. Separate from the LOD ladder (`lod/adaptiveLod.ts`), which decides what is too
 * small to see: the two share its hysteresis but not their targets. Like it, a tier only
 * changes how much is *drawn*, never simulation state.
 */
import type { PlantDetail } from '../modes/plant/drawing/PlantLayers'
import { KEY_LIGHT_SHADOW } from './createRenderer'

export type QualityTier = 'low' | 'medium' | 'high'

/** Cheapest first: the band the governor moves in. */
export const QUALITY_TIERS: readonly QualityTier[] = ['low', 'medium', 'high']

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
  low: { maxDpr: 1, shadowMapSize: 512, branchSides: 0.5, leafRows: 0.5, gemBounces: 0, aoSamples: 0, bloom: false },
  medium: { maxDpr: 1.25, shadowMapSize: 768, branchSides: 0.7, leafRows: 0.75, gemBounces: 3, aoSamples: 7, bloom: true },
  high: { maxDpr: 1.5, shadowMapSize: KEY_LIGHT_SHADOW.mapSize[0], branchSides: 1, leafRows: 1, gemBounces: 6, aoSamples: 13, bloom: true },
}

/** The tier the page URL pins (`?quality=low|medium|high`), or null. */
export function qualityFromSearch(search: string): QualityTier | null {
  const q = new URLSearchParams(search).get('quality')
  return QUALITY_TIERS.includes(q as QualityTier) ? (q as QualityTier) : null
}

const reduced = new WeakMap<PlantDetail, Partial<Record<QualityTier, PlantDetail>>>()

/**
 * A view's plant detail at a tier. The same object comes back for the same pair (and `detail`
 * itself at `high`), so a memo keyed on it only rebuilds when something changed.
 */
export function qualityDetail(detail: PlantDetail, tier: QualityTier): PlantDetail {
  if (tier === 'high') return detail
  let byTier = reduced.get(detail)
  if (!byTier) reduced.set(detail, (byTier = {}))
  const { branchSides, leafRows } = QUALITY[tier]
  return (byTier[tier] ??= {
    branchSides: Math.max(4, Math.round(detail.branchSides * branchSides)),
    leafRows: Math.max(2, Math.round(detail.leafRows * leafRows)),
  })
}
