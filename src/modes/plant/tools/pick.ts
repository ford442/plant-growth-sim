/**
 * Which plant a ray meets (pure). The branches and leaves are instances whose boxes move every frame,
 * so three.js is not asked: the box of each cluster of the pose that is on the screen first
 * (`plantClusters.ts`), then the branches and leaves inside the ones that are hit. It runs when the
 * pointer moves, never per frame.
 */
import { LEAF_STRIDE } from '../../../simulation/LSystemMorph'
import type { MorphedPlant } from '../drawing/MorphedPlant'
import { foliageScale } from '../drawing/heroScale'
import { LEAF_LENGTH } from '../drawing/leafGeometry'

export type Vec3 = readonly [number, number, number]

/** The part of a {@link MorphedPlant} that is read: its pose. */
export type Posed = Pick<MorphedPlant, 'clusters' | 'clusterBounds' | 'segmentPose' | 'girths' | 'twigRadius' | 'leafPose' | 'top'>

export interface Standing {
  id: string
  x: number
  z: number
  yaw: number
  /** Scene units per plant unit it is drawn at. */
  scale: number
  /** Has it leaves to be hit by? */
  leafy: boolean
  plant: Posed
}

/** Half the width of a blade over its length, near enough for a pointer. */
const BLADE = 0.25

/** Distance along the ray (unit `d` from `o`) where it enters the box at `b[i…i+5]` grown by `pad`, or Infinity. */
function enters(o: Vec3, d: Vec3, b: Float32Array, i: number, pad: number): number {
  let near = 0
  let far = Infinity
  for (let a = 0; a < 3; a++) {
    const inv = 1 / d[a]
    const t0 = (b[i + a] - pad - o[a]) * inv
    const t1 = (b[i + 3 + a] + pad - o[a]) * inv
    // (a ray along a face gives NaN, which these comparisons let through)
    if (Math.min(t0, t1) > near) near = Math.min(t0, t1)
    if (Math.max(t0, t1) < far) far = Math.max(t0, t1)
  }
  return near <= far ? near : Infinity
}

/** Where the ray passes within `radius + slop × distance` of the stretch from `p` along `e`, or Infinity. */
function meets(o: Vec3, d: Vec3, px: number, py: number, pz: number, ex: number, ey: number, ez: number, radius: number, slop: number): number {
  const wx = o[0] - px
  const wy = o[1] - py
  const wz = o[2] - pz
  const ee = ex * ex + ey * ey + ez * ez
  const de = d[0] * ex + d[1] * ey + d[2] * ez
  const dw = d[0] * wx + d[1] * wy + d[2] * wz
  const ew = ex * wx + ey * wy + ez * wz
  const across = ee - de * de
  // the closest point of the stretch to the line, then of the ray to that point
  const s = Math.min(1, Math.max(0, across > 1e-12 ? (ew - de * dw) / across : 0))
  const t = Math.max(0, s * de - dw)
  const off = Math.hypot(wx + t * d[0] - s * ex, wy + t * d[1] - s * ey, wz + t * d[2] - s * ez)
  return off <= radius + slop * t ? t : Infinity
}

/**
 * The plant nearest along the ray from `origin` in `direction` (unit), or null. `slop` is how far off
 * a near miss may be, in radians: a few pixels, since a twig is thinner than any pointer is steady.
 */
export function pickPlant(origin: Vec3, direction: Vec3, bed: readonly Standing[], slop: number): string | null {
  let best = Infinity
  let found: string | null = null
  for (const { id, x, z, yaw, scale, leafy, plant } of bed) {
    // into the plant's own axes and units
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)]
    const [ox, oy, oz] = [(origin[0] - x) / scale, origin[1] / scale, (origin[2] - z) / scale]
    const o: Vec3 = [c * ox - s * oz, oy, s * ox + c * oz]
    const d: Vec3 = [c * direction[0] - s * direction[2], direction[1], s * direction[0] + c * direction[2]]
    const { clusters, clusterBounds, segmentPose: p, leafPose: l } = plant
    const pad = slop * Math.hypot(...o)
    const blade = foliageScale(plant.top) * LEAF_LENGTH
    const limit = best / scale
    let nearest = limit
    for (let k = 0; k < clusters.count; k++) {
      if (enters(o, d, clusterBounds, k * 6, pad) >= nearest) continue
      for (let i = clusters.segmentStart[k]; i < clusters.segmentStart[k + 1]; i++) {
        const q = i * 6
        const t = meets(o, d, p[q], p[q + 1], p[q + 2], p[q + 3] - p[q], p[q + 4] - p[q + 1], p[q + 5] - p[q + 2], plant.girths[i] * plant.twigRadius, slop)
        if (t < nearest) nearest = t
      }
      if (!leafy) continue
      for (let j = clusters.leafStart[k]; j < clusters.leafStart[k + 1]; j++) {
        const q = j * LEAF_STRIDE
        const long = l[q + 6] * blade
        if (long === 0) continue
        const t = meets(o, d, l[q], l[q + 1], l[q + 2], l[q + 3] * long, l[q + 4] * long, l[q + 5] * long, long * BLADE, slop)
        if (t < nearest) nearest = t
      }
    }
    // (not `nearest * scale < best`: with nothing hit, rounding alone can make that true)
    if (nearest < limit) {
      best = nearest * scale
      found = id
    }
  }
  return found
}

/** Where the ray comes down on the ground (y = 0), or null: it looks up, or from below. */
export function groundUnder(origin: Vec3, direction: Vec3): { x: number; z: number } | null {
  if (origin[1] <= 0 || direction[1] >= -1e-6) return null
  const t = -origin[1] / direction[1]
  return { x: origin[0] + t * direction[0], z: origin[2] + t * direction[2] }
}
