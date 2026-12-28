import type * as THREE from 'three'

/** How the hero plant leans in the wind at wall-clock time `t`: the plant and whatever is drawn on it lean together. */
export function heroSway(t: number, wind: number, out: THREE.Euler): void {
  out.set(Math.sin(t * 0.7) * 0.008 * wind, 0, Math.sin(t * 1.2) * 0.015 * Math.min(wind, 8))
}
