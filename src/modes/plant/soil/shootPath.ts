import { LEAF_STRIDE } from '../../../simulation/LSystemMorph'
import type { SeasonLook } from '../drawing/leafAppearance'
import { hasFallen, leafUnfold } from '../drawing/leafAppearance'
import { LEAF_DRAWS } from '../drawing/leafDraws'
import { LEAF_LENGTH } from '../drawing/leafGeometry'
import { foliageScale } from '../drawing/heroScale'
import type { MorphedPlant } from '../drawing/MorphedPlant'
import type { Shoot } from './waterFlow'

/** What is read off a drawn plant. `MorphedPlant` is one. */
export type ShootPlant = Pick<MorphedPlant, 'segmentPose' | 'segmentParent' | 'leafPose' | 'leafSegment' | 'leafKey' | 'leafDraws' | 'top'>

/** Where along its blade a leaf lets the water go. */
const EXIT = 0.45

/**
 * The way from the stem base to each leaf of the plant on screen, for the water that takes it: up
 * the drawn segments' parent chain and out along the blade. Reads the shared `MorphedPlant` and
 * writes nothing to it.
 *
 * Lengths and leaf areas are measured by {@link measure}, a few times a second; positions come from
 * the live pose, so the water stays in the stem as it grows.
 */
export class ShootPath implements Shoot {
  /** Metres per plant unit. */
  scale = 1
  /** Way from the stem base to the far end of each segment, plant units. */
  private readonly along: Float32Array
  /** Running total of leaf area, for picking one. */
  private readonly area: Float64Array
  private foliage = 1
  private index: Map<number, number> | null = null

  constructor(readonly plant: ShootPlant) {
    this.along = new Float32Array(plant.segmentParent.length)
    this.area = new Float64Array(plant.leafSegment.length)
  }

  /** Take the lengths and the leaves of the current pose and season. */
  measure(look: SeasonLook): void {
    const { segmentPose: p, segmentParent, leafPose, leafDraws, top } = this.plant
    for (let i = 0; i < segmentParent.length; i++) {
      const o = i * 6
      const before = segmentParent[i] < 0 ? 0 : this.along[segmentParent[i]] // a parent's id is lower
      this.along[i] = before + Math.hypot(p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2])
    }
    this.foliage = foliageScale(top)
    let total = 0
    for (let j = 0; j < this.area.length; j++) {
      const order = leafDraws[j * LEAF_DRAWS]
      const size = hasFallen(order, look.shed) ? 0 : leafPose[j * LEAF_STRIDE + 6] * leafUnfold(order, look.leaf)
      total += size * size
      this.area[j] = total
    }
  }

  pick(u: number): number {
    const n = this.area.length
    const total = n > 0 ? this.area[n - 1] : 0
    if (!(total > 0)) return -1
    const want = Math.min(u, 1 - 1e-9) * total
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.area[mid] > want) hi = mid
      else lo = mid + 1
    }
    return lo
  }

  length(leaf: number): number {
    return (this.stalk(leaf) + this.blade(leaf)) * this.scale
  }

  at(leaf: number, d: number, out: Float32Array): void {
    const { segmentPose: p, segmentParent, leafPose, leafSegment } = this.plant
    const way = d / this.scale
    const o = leaf * LEAF_STRIDE
    const past = way - this.stalk(leaf)
    if (past >= 0) {
      for (let a = 0; a < 3; a++) out[a] = (leafPose[o + a] + leafPose[o + 3 + a] * past) * this.scale
      return
    }
    // back from the leaf to the segment that holds this point
    let i = leafSegment[leaf]
    while (segmentParent[i] >= 0 && this.along[segmentParent[i]] > way) i = segmentParent[i]
    const from = segmentParent[i] < 0 ? 0 : this.along[segmentParent[i]]
    const span = this.along[i] - from
    const f = span > 0 ? Math.min(1, (way - from) / span) : 1
    const s = i * 6
    for (let a = 0; a < 3; a++) out[a] = (p[s + a] + (p[s + 3 + a] - p[s + a]) * f) * this.scale
  }

  /** The number `leaf` of `from` (this plant a stage earlier or later) has here, or −1. */
  find(from: ShootPlant, leaf: number): number {
    this.index ??= new Map(Array.from(this.plant.leafKey, (key, j) => [key, j]))
    return this.index.get(from.leafKey[leaf]) ?? -1
  }

  private stalk(leaf: number): number {
    const i = this.plant.leafSegment[leaf]
    return i < 0 ? 0 : this.along[i]
  }

  private blade(leaf: number): number {
    return EXIT * this.plant.leafPose[leaf * LEAF_STRIDE + 6] * LEAF_LENGTH * this.foliage
  }
}
