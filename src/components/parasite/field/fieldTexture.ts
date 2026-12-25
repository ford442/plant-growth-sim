/**
 * The cat-odour field as a texture, written in place.
 *
 * Pure and allocation-free: the component owns one `Uint8ClampedArray` for the
 * life of the view and this fills it. The simulation's field is a
 * `Float64Array` of `ODOUR_CELLS²` in row-major order, and so is the texture, so
 * the mapping is one-to-one with no resampling.
 */

import { ODOUR_CELLS } from '../../../simulation/parasite/behaviour/arena'
import { ODOUR_FULL_SCALE, odourRamp } from './palette'

/** Bytes a full odour texture needs (RGBA). */
export const ODOUR_TEXTURE_BYTES = ODOUR_CELLS * ODOUR_CELLS * 4

const rgb: [number, number, number] = [0, 0, 0]

/**
 * Write `field` into `out` as RGBA bytes. Alpha carries the concentration too,
 * so the layer can be blended over the ground and simply vanish where no cat has
 * been rather than laying a flat sheet over the whole arena.
 */
export function writeOdourTexture(field: Float64Array, out: Uint8ClampedArray): void {
  for (let i = 0; i < ODOUR_CELLS * ODOUR_CELLS; i++) {
    const t = field[i] / ODOUR_FULL_SCALE
    odourRamp(t, rgb)
    const o = i * 4
    out[o] = rgb[0] * 255
    out[o + 1] = rgb[1] * 255
    out[o + 2] = rgb[2] * 255
    // a cell no cat has visited stays fully transparent
    out[o + 3] = Math.min(1, Math.sqrt(t < 0 ? 0 : t)) * 235
  }
}
