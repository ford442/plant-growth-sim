/**
 * A plant grown from its form (pure): the graph of metamers at one stage, as the segments and
 * leaves the rest of the app reads. Design: `docs/design/architecture.md`.
 *
 * It is in closed form. A metamer knows the stage it was laid down at, so everything about it
 * follows from its age and nothing is replayed. Whatever has a name keeps it for life, which is how
 * `formMorph.ts` finds the same part again a stage later; chance is a hash of the plant's seed and
 * a bud's name, never a running generator.
 */
import { MEAN_LEAF_SIZE, leafNoise, leafSpec, pipeThickness, type Leaf, type Segment } from '../LSystem'
import { LEAF_KEY_BITS } from '../LSystemMorph'
import type { Profile, SpeciesForm } from './form'

export interface GrownLeaf extends Leaf {
  /** The segment it sits at the end of. */
  segment: number
}

/** Segments parents first and depth first, so a subtree is a run of ids; leaves in the order of their segments. */
export interface GrownArchitecture {
  segments: Segment[]
  leaves: GrownLeaf[]
}

/** A metamer just laid down is this share of its full size. */
const BUD = 0.1
/** Leaves of one node differ from plant to plant by up to this much either way. */
const LEAF_VARIATION = 0.12
/** The segment every axis ends in. */
const APEX = -1
/** Parts of a node's name: its bud, times this, plus 0 for the internode and 1, 2 for the pieces of the petiole. */
const PARTS = 3

const RAD = Math.PI / 180

/** From bud to full size: `age` 0–1. */
const grownTo = (age: number) => BUD + (1 - BUD) * age

const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

/** The parabola through a profile's three values, at `u` ∈ [0, 1]. */
const along = ([first, middle, last]: Profile, u: number) => first * (1 - u) * (1 - 2 * u) + middle * 4 * u * (1 - u) + last * u * (2 * u - 1)

type Vec3 = [number, number, number]

/** `lean` degrees from upright, towards `turn` degrees round the stem. Past 90 it points at the ground. */
const heading = (lean: number, turn: number): Vec3 => [
  Math.sin(lean * RAD) * Math.cos(turn * RAD),
  Math.cos(lean * RAD),
  Math.sin(lean * RAD) * Math.sin(turn * RAD),
]

/**
 * The plant of `form` grown from `seed`, at `stage` of its development. In this first step the seed
 * decides leaf sizes only: where a leaf is does not depend on it (`ecosystem/canopy.ts` counts on that).
 */
export function growArchitecture({ stem, ...body }: SpeciesForm, seed: number, stage: number): GrownArchitecture {
  const segments: Segment[] = []
  const leaves: GrownLeaf[] = []
  const pipes: number[] = []
  const { size: leafSize, spread } = leafSpec(body)

  /** Grow a segment on from the end of `parent`; its id. */
  const add = (parent: number, src: number, generation: number, [x, y, z]: Vec3, length: number, tipPipes: number): number => {
    const start: Vec3 = parent < 0 ? [0, 0, 0] : [...segments[parent].end]
    const end: Vec3 = [start[0] + x * length, start[1] + y * length, start[2] + z * length]
    pipes.push(tipPipes)
    return segments.push({ start, end, thickness: 0, endThickness: 0, generation, src, parent }) - 1
  }
  const unfold = (segment: number, src: number, direction: Vec3, share: number) =>
    leaves.push({ position: [...segments[segment].end], direction, size: MEAN_LEAF_SIZE * leafSize * share, src, segment })

  let tip = -1
  for (let k = 0; k < stem.nodes; k++) {
    const u = k / (stem.nodes - 1)
    const born = stem.emergence * Math.sqrt(u)
    if (born > stage) break
    const age = smooth((stage - born) / stem.expansion)
    const grown = grownTo(age)
    tip = add(tip, k * 2 * PARTS, 0, [0, 1, 0], along(stem.internode, u) * grown, 1)

    const share = along(stem.blade, u) * grown
    const lean = stem.lean[0] + (stem.lean[1] - stem.lean[0]) * age
    for (let side = 0; side < (k < stem.pairs ? 2 : 1); side++) {
      const bud = k * 2 + side
      const turn = k < stem.pairs ? k * 90 + side * 180 : k * stem.divergence
      // two pieces, the outer one bending over, so that the petiole is an arch
      const inner = add(tip, bud * PARTS + 1, 1, heading(lean, turn), (stem.petiole * share) / 2, share * share)
      const outer = add(inner, bud * PARTS + 2, 1, heading(lean + 0.25 * spread * age, turn), (stem.petiole * share) / 2, share * share)
      const key = (Math.ceil(born) + 1) * 2 ** LEAF_KEY_BITS + bud
      unfold(outer, key, heading(lean + spread * age, turn), share * (1 + LEAF_VARIATION * (2 * leafNoise(seed, bud) - 1)))
    }
  }

  // the neck lengthens, and the head on it draws its pipes, once the last leaf is out
  const head = grownTo(smooth((stage - stem.emergence) / stem.expansion))
  const apex = add(tip, APEX, 0, [0, 1, 0], stem.apex.length * head, stem.apex.pipes * head * head)
  unfold(apex, 0, [0, 1, 0], stem.apex.blade)

  pipeThickness(segments, body, pipes)
  return { segments, leaves }
}
