/**
 * What one plant is made of, in numbers (pure): its species' rows with its own differences applied.
 *
 * The tables (`SPECIES_PHYSIOLOGY`, `SPECIES_ECOLOGY`, `SPECIES_ROOTS`, `SPECIES_TISSUE`) say what is
 * true of a species. Nothing that grows, feeds, seeds or kills a plant reads them by name: it is
 * handed the plant's own rows, which come from {@link phenotypeOf}, so two plants of one species can
 * differ. The kernels take the row they need and never look it up, which makes a forgotten one a
 * compile error.
 *
 * No plant carries differences yet: they will be read from its genome (issue #105, step 2). Until
 * then every phenotype *is* its species', the same objects as in the tables.
 *
 * Not here: the shape (`architecture/species.ts`) and with it the crown that shades
 * (`ecosystem/canopy.ts`), which one species still shares.
 */
import { SPECIES_ECOLOGY, type SpeciesEcology } from './ecosystem/member'
import { SPECIES_PHYSIOLOGY, type SpeciesPhysiology } from './physiology'
import { SPECIES_ROOTS, type RootSystemDef } from './SoilField'
import { SPECIES_IDS, type SpeciesId } from './species'
import { SPECIES_TISSUE, type TissueSpecies } from './TissueGrowth'

/** Everything the rules read about a plant that is not its state. */
export interface Phenotype {
  readonly physiology: SpeciesPhysiology
  readonly ecology: SpeciesEcology
  readonly roots: RootSystemDef
  readonly tissue: TissueSpecies
}

/** The numbers in which a plant is not its species' mean; a nested row (`stomata`, `phenology`) is given whole. */
export interface PhenotypeDifferences {
  readonly physiology?: Partial<Omit<SpeciesPhysiology, 'id'>>
  readonly ecology?: Partial<SpeciesEcology>
  readonly roots?: Partial<RootSystemDef>
  readonly tissue?: Partial<TissueSpecies>
}

/** A plant, a seed or a planting: whatever has a species, and may have differences from it. */
export interface PhenotypeSource {
  readonly species: SpeciesId
  /** Never written to once it is on a plant: {@link phenotypeOf} keeps what it made of it. */
  readonly differences?: PhenotypeDifferences | undefined
}

const SPECIES_PHENOTYPES = Object.fromEntries(
  SPECIES_IDS.map((id) => [
    id,
    { physiology: SPECIES_PHYSIOLOGY[id], ecology: SPECIES_ECOLOGY[id], roots: SPECIES_ROOTS[id], tissue: SPECIES_TISSUE[id] },
  ]),
) as Record<SpeciesId, Phenotype>

/** What has been worked out: asked for at every step of every plant, so each is made once. */
const made = new WeakMap<PhenotypeDifferences, Phenotype>()

/**
 * The numbers this plant lives by. Without differences they are the species' own, the same object
 * every time; a row nothing differs in is the table's.
 */
export function phenotypeOf({ species, differences }: PhenotypeSource): Phenotype {
  const mean = SPECIES_PHENOTYPES[species]
  if (!differences) return mean
  const known = made.get(differences)
  if (known?.physiology.id === species) return known
  const { physiology, ecology, roots, tissue } = differences
  if (!physiology && !ecology && !roots && !tissue) return mean
  const own: Phenotype = {
    physiology: physiology ? { ...mean.physiology, ...physiology } : mean.physiology,
    ecology: ecology ? { ...mean.ecology, ...ecology } : mean.ecology,
    roots: roots ? { ...mean.roots, ...roots } : mean.roots,
    tissue: tissue ? { ...mean.tissue, ...tissue } : mean.tissue,
  }
  made.set(differences, own)
  return own
}
