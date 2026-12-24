/**
 * The plant and gem key light: where it stands and how its shadow camera is framed (pure).
 */

/** Scene position of the key `directionalLight`; it looks at the origin. Leaves turn towards it. */
export const KEY_LIGHT_POSITION: readonly [number, number, number] = [8, 12, 5]

/** Left, right, top and bottom of an orthographic shadow camera, scene units. */
export interface ShadowRect {
  left: number
  right: number
  top: number
  bottom: number
}

const [LX, LY, LZ] = KEY_LIGHT_POSITION
const L = Math.hypot(LX, LY, LZ)
// the shadow camera's own axes: it looks from the light at the origin with +Y up
const Z = [LX / L, LY / L, LZ / L]
const XL = Math.hypot(Z[2], Z[0])
const X = [Z[2] / XL, 0, -Z[0] / XL]
const Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]]

/** Smallest half-width of a fitted frustum: a seedling a few centimetres tall. */
const MIN_HALF = 0.05
/** Each side is rounded outwards to this fraction of the size (a power of two), so a growing plant does not make the shadow edge crawl. */
const STEPS = 8

/**
 * The tightest shadow frustum around the box `min`–`max`. The box's shadow on the ground
 * needs no extra room: it lies along the same light rays, so it projects onto the same
 * rectangle. Writes into `out` and returns it; allocation-free.
 */
export function fitShadowRect(
  min: { x: number; y: number; z: number },
  max: { x: number; y: number; z: number },
  out: ShadowRect,
): ShadowRect {
  let left = Infinity
  let right = -Infinity
  let bottom = Infinity
  let top = -Infinity
  for (let k = 0; k < 8; k++) {
    const x = k & 1 ? max.x : min.x
    const y = k & 2 ? max.y : min.y
    const z = k & 4 ? max.z : min.z
    const u = x * X[0] + y * X[1] + z * X[2]
    const v = x * Y[0] + y * Y[1] + z * Y[2]
    if (u < left) left = u
    if (u > right) right = u
    if (v < bottom) bottom = v
    if (v > top) top = v
  }
  const step = Math.pow(2, Math.ceil(Math.log2(Math.max(2 * MIN_HALF, right - left, top - bottom)))) / STEPS
  // a quarter step of air, so nothing sits on the very edge of the map
  out.left = Math.floor(left / step - 0.25) * step
  out.right = Math.ceil(right / step + 0.25) * step
  out.bottom = Math.floor(bottom / step - 0.25) * step
  out.top = Math.ceil(top / step + 0.25) * step
  return out
}
