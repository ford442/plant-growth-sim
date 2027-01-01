/**
 * Whether plants *receive* the key light's shadow, on top of casting it, is up to the quality tier
 * (`QUALITY.plantShadows`: only `ultra`). What it costs has not been measured on a GPU
 * (`docs/design/rendering-pipeline.md`). `?shadows=plants` turns it on at any tier, for the bench.
 */
export const plantsReceiveShadows = (search: string): boolean => new URLSearchParams(search).get('shadows') === 'plants'
