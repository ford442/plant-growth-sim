/** Per-species anatomy: how fast the cambium works and what it makes. */

import type { SpeciesId } from '../species'

export interface TissueSpecies {
  /** Days for one cambial cell cycle under ideal conditions. */
  cycleDays: number
  /** Xylem cells made per phloem cell (wood is made far faster than bark). */
  xylemPerPhloem: number
  /** Final radial size of xylem cells born at the start / end of the season. */
  earlySize: number
  lateSize: number
  /** Chance a new xylem cell is a vessel element, early / late in the season. */
  vesselEarly: number
  vesselLate: number
  /** Vessels are this many times wider than fibres of the same age. */
  vesselScale: number
  /** One-line anatomy note for the panel. */
  note: string
}

/** Typed on `SpeciesId`, so adding a species without a tissue preset is a compile error. */
export const SPECIES_TISSUE: Record<SpeciesId, TissueSpecies> = {
  sunflower: {
    cycleDays: 0.95,
    xylemPerPhloem: 3,
    earlySize: 15,
    lateSize: 9,
    vesselEarly: 0.35,
    vesselLate: 0.22,
    vesselScale: 1.7,
    note: 'Herbaceous eudicot: a soft stem with a thin cylinder of wood and mostly diffuse vessels.',
  },
  oak: {
    cycleDays: 1.2,
    xylemPerPhloem: 5,
    earlySize: 20,
    lateSize: 6,
    vesselEarly: 0.72,
    vesselLate: 0.04,
    vesselScale: 2,
    note: 'Ring-porous: wide earlywood vessels in spring, dense fibre latewood after, so each ring reads clearly.',
  },
  rose: {
    cycleDays: 1.1,
    xylemPerPhloem: 4,
    earlySize: 16,
    lateSize: 7,
    vesselEarly: 0.3,
    vesselLate: 0.18,
    vesselScale: 1.8,
    note: 'Woody shrub: diffuse-porous wood with vessels spread evenly through the ring.',
  },
  fern: {
    cycleDays: 1.5,
    xylemPerPhloem: 2,
    earlySize: 12,
    lateSize: 9,
    vesselEarly: 0,
    vesselLate: 0,
    vesselScale: 1,
    note: 'Schematic: ferns have no vascular cambium and conduct through tracheids (no vessels). Shown with the same growth model for comparison.',
  },
  bamboo: {
    cycleDays: 0.8,
    xylemPerPhloem: 2,
    earlySize: 11,
    lateSize: 7,
    vesselEarly: 0.5,
    vesselLate: 0.3,
    vesselScale: 1.8,
    note: 'Schematic: monocots keep scattered vascular bundles and have no cambium, so they never thicken. Shown with the same growth model for comparison.',
  },
  ivy: {
    cycleDays: 1,
    xylemPerPhloem: 3.5,
    earlySize: 17,
    lateSize: 8,
    vesselEarly: 0.6,
    vesselLate: 0.4,
    vesselScale: 2.2,
    note: 'Liana: very wide vessels move water fast through a slender climbing stem.',
  },
}

export function tissueSpecies(id: string): TissueSpecies {
  return SPECIES_TISSUE[id as SpeciesId] ?? SPECIES_TISSUE.sunflower
}
