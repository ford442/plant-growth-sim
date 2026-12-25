/** Plant species ids, shared by the store and every per-species table (L-system, tissue, roots). */
export type SpeciesId = 'sunflower' | 'oak' | 'rose' | 'fern' | 'bamboo' | 'ivy'

/** Every species, in the order the pickers list them. */
export const SPECIES_IDS: readonly SpeciesId[] = ['sunflower', 'oak', 'rose', 'fern', 'bamboo', 'ivy']
