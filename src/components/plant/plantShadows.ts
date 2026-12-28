/**
 * Whether plants *receive* the key light's shadow, on top of casting it. Off: what it costs has
 * not been measured on a GPU (`docs/design/rendering-pipeline.md`), and it costs a shadow lookup
 * for every lit pixel of a plant. `?shadows=plants` turns it on, for a look and for the bench.
 */
export const plantsReceiveShadows = (search: string): boolean => new URLSearchParams(search).get('shadows') === 'plants'
