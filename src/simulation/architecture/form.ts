/**
 * What is true of a species' shape, as data. `grow.ts` builds a plant from it and knows no species
 * by name. Design: `docs/design/architecture.md`.
 *
 * Lengths are in plant units: a grown plant is at most 2 tall, so its leaves are drawn at the size
 * given here (`foliageScale` in `modes/plant/drawing/heroScale.ts` starts above that).
 */
import type { PlantBody } from '../LSystem'
import type { SpeciesId } from '../species'

/** A quantity along an axis: at its first node, half way up and at its last, with a smooth curve through the three. */
export type Profile = readonly [first: number, middle: number, last: number]

/**
 * An axis: a row of metamers (an internode, the node at its end, the leaves there) laid down by a
 * tip. Every axillary bud of the sunflower stays asleep, so nothing here says when one breaks yet.
 */
export interface AxisForm {
  /** Metamers the tip lays down before it turns into the apex. */
  nodes: number
  /** This many of the first nodes have two opposite leaves, each pair crosswise to the last; the others have one. */
  pairs: number
  /** Degrees round the stem from one single leaf to the next. */
  divergence: number
  /** Stages it takes to lay all nodes down. The tip speeds up: node `k` of `n` appears at `emergence · √(k / (n − 1))`. */
  emergence: number
  /** Stages a metamer takes from bud to full size. */
  expansion: number
  /** Length of a grown internode. */
  internode: Profile
  /** Blade length, as a share of the species' typical leaf (`PlantBody.leaf.size`). */
  blade: Profile
  /** Length of the petiole of a leaf of share 1. */
  petiole: number
  /** Degrees between petiole and stem, young and old. The blade hangs `leaf.spread` further over when old. */
  lean: readonly [young: number, old: number]
  /** The tip: the length of the neck under a full flower head, the share of the last leaf (which the flower opens over), and the pipes the head takes (a leaf of share 1 takes one). */
  apex: { length: number; blade: number; pipes: number }
}

export interface SpeciesForm extends PlantBody {
  stem: AxisForm
}

/** The species grown from buds; the others are still in `SPECIES_LSYSTEMS`. */
export const SPECIES_FORMS = {
  // one unbranched stem: cotyledons and the first true leaves in pairs, then a spiral, largest leaves
  // in the middle, and a head on top
  sunflower: {
    thickness: 0.011,
    pipeExponent: 2.3,
    color: '#6f8f3f',
    leafColor: '#3d8b3d',
    leaf: { shape: 'heart', aspect: 1.15, size: 1.34, spread: 55, fold: 0.1, curl: 0.16 },
    stem: {
      nodes: 25,
      pairs: 3,
      divergence: 137.5,
      emergence: 5,
      expansion: 2,
      internode: [0.09, 0.08, 0.05],
      blade: [0.4, 1, 0.35],
      petiole: 0.19,
      lean: [25, 60],
      apex: { length: 0.08, blade: 0.1, pipes: 10 },
    },
  },
} satisfies Partial<Record<SpeciesId, SpeciesForm>>

export type FormSpecies = keyof typeof SPECIES_FORMS
