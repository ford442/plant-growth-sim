/**
 * How strongly the stone on screen glows of its own (`glowLevel`, 0–1). The gem views write it as
 * they work out the stone's appearance; the post pass reads it for the bloom, so a ruby spills
 * light and a white quartz, however bright its facets, does not. View state on the frame path,
 * like `plantSun`, so a plain object rather than a store.
 */
export const gemGlow = { current: 0 }
