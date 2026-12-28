import { STUDIO, type SkyLight } from '../../../rendering'

/**
 * The light the plant views are drawn under this frame. `SunRig` writes it, first thing in the
 * frame; the key light, the leaves (which turn to it) and the ground shadows read it. View state
 * on the frame path, like `plantSceneBounds`, so a plain object rather than a store.
 */
export const plantSun: { current: SkyLight } = { current: STUDIO }

/** The light's direction in the axes of a plant turned by `yaw` about the vertical, into `out`. */
export function lightFor(yaw: number, out: [number, number, number]): [number, number, number] {
  const [x, y, z] = plantSun.current.direction
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  out[0] = c * x - s * z
  out[1] = y
  out[2] = s * x + c * z
  return out
}
