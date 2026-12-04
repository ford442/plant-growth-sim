/**
 * Display scale of the focused ("hero") plant in the single-plant views: the sim's
 * `height` (m) over the 1.8 the L-system presets are tuned around, never below 0.3 so
 * a seedling is still visible. The architecture / roots views and the GLB export all
 * read it, so the file is the size the plant was drawn at.
 */
export const HERO_MIN_SCALE = 0.3
const REFERENCE_HEIGHT = 1.8

export function heroScale(height: number): number {
  return Math.max(HERO_MIN_SCALE, height / REFERENCE_HEIGHT)
}
