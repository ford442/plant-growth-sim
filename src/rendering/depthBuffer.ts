/**
 * Which depth buffer the renderer gets, and the near plane that goes with it.
 *
 * - `reversed`: depth runs from 1 at the near plane to 0 far away. No material writes depth in its
 *   shader, so the GPU can reject hidden fragments before shading them (early-z). WebGL needs
 *   `EXT_clip_control` for it; a WebGPU device always can.
 * - `log`: logarithmic depth, for a device without that extension. Every material writes
 *   `gl_FragDepth`, which turns early-z off.
 *
 * Exactly one is ever asked for: three warns on every start when asked for both, and r186 turned
 * both on.
 *
 * Reversed depth is far more precise than log depth in a floating-point buffer. The canvas's own
 * buffer is the browser's choice, though, and commonly 24-bit fixed point, where reversing gains
 * nothing over ordinary depth: a step at distance z is z² / (near · 2²⁴) world units. With the near
 * planes the scales ask for (0.001 in the cellular view) that is coarser than the gaps between its
 * layers. So the near plane follows the camera ({@link fittedNear}), which makes the step
 * proportional to the viewing distance whatever the buffer is made of.
 */

export type DepthMode = 'reversed' | 'log'

/** URL query key: `?depth=log` pins the fallback (tests, and the before/after of the frame-cost bench). */
export const DEPTH_PARAM = 'depth'

/** The depth buffer to ask for. `canReverse`: the backend is WebGPU, or its context has `EXT_clip_control`. */
export function pickDepthMode(canReverse: boolean, search: string): DepthMode {
  if (new URLSearchParams(search).get(DEPTH_PARAM) === 'log') return 'log'
  return canReverse ? 'reversed' : 'log'
}

/** The two constructor flags either renderer takes; never both true. */
export const depthFlags = (mode: DepthMode) => ({
  reversedDepthBuffer: mode === 'reversed',
  logarithmicDepthBuffer: mode === 'log',
})

/** What a live renderer is really using, whichever class it is. Null when it has plain depth. */
export function describeDepth(renderer: unknown): DepthMode | null {
  const r = renderer as { isWebGPURenderer?: boolean; capabilities?: DepthCaps } & DepthCaps
  // the classic renderer lists them among its capabilities, the node one as its own properties
  const caps = r.isWebGPURenderer ? r : r.capabilities
  if (caps?.reversedDepthBuffer) return 'reversed'
  return caps?.logarithmicDepthBuffer ? 'log' : null
}

interface DepthCaps {
  reversedDepthBuffer?: boolean
  logarithmicDepthBuffer?: boolean
}

/** The near plane as a share of the distance to what the camera orbits. */
export const NEAR_SHARE = 0.01

/**
 * The near plane for a camera `distance` away from its orbit target, never nearer than the scale's
 * own `base`. Log depth is as precise at any near plane, so there it stays at `base`.
 */
export function fittedNear(mode: DepthMode | null, base: number, distance: number): number {
  return mode === 'log' ? base : Math.max(base, distance * NEAR_SHARE)
}

/** Smallest difference in distance a 24-bit fixed-point buffer can hold at `z`, reversed or not, world units. */
export function fixedPointStep(z: number, near: number, far: number): number {
  return (z * z * (far - near)) / (near * far * 2 ** 24)
}
