/**
 * The plant and gem key light: where it stands and how its shadow camera is framed (pure).
 */

/** Scene position of the key `directionalLight`; it looks at the origin. Leaves turn towards it. */
export const KEY_LIGHT_POSITION: readonly [number, number, number] = [8, 12, 5]

/** Distance of the key light from the origin. A moving sun keeps it, so the shadow camera's near and far stay right. */
export const KEY_LIGHT_DISTANCE = Math.hypot(...KEY_LIGHT_POSITION)

/** Left, right, top and bottom of an orthographic shadow camera, scene units. */
export interface ShadowRect {
  left: number
  right: number
  top: number
  bottom: number
}

/** Smallest half-width of a fitted frustum: a seedling a few centimetres tall. */
const MIN_HALF = 0.05
/** Each side is rounded outwards to this fraction of the size (a power of two), so a growing plant does not make the shadow edge crawl. */
const STEPS = 8

/**
 * The tightest shadow frustum around the box `min`–`max`. The box's shadow on the ground
 * needs no extra room: it lies along the same light rays, so it projects onto the same
 * rectangle. `light` is where the light stands (any distance, never straight overhead).
 * Writes into `out` and returns it; allocation-free.
 */
export function fitShadowRect(
  min: { x: number; y: number; z: number },
  max: { x: number; y: number; z: number },
  out: ShadowRect,
  light: readonly [number, number, number] = KEY_LIGHT_POSITION,
): ShadowRect {
  // the shadow camera's own axes: it looks from the light at the origin with +Y up
  const l = Math.hypot(light[0], light[1], light[2])
  const zx = light[0] / l
  const zy = light[1] / l
  const zz = light[2] / l
  const xl = Math.hypot(zx, zz)
  const xx = zz / xl
  const xz = -zx / xl
  const yx = zy * xz
  const yy = zz * xx - zx * xz
  const yz = -zy * xx
  let left = Infinity
  let right = -Infinity
  let bottom = Infinity
  let top = -Infinity
  for (let k = 0; k < 8; k++) {
    const x = k & 1 ? max.x : min.x
    const y = k & 2 ? max.y : min.y
    const z = k & 4 ? max.z : min.z
    const u = x * xx + z * xz
    const v = x * yx + y * yy + z * yz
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
