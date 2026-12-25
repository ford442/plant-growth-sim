/** Which cells of the shared soil can be seen, and what colour they are (pure; `SoilBlock.tsx` draws them). */
import { rampColor } from '../../simulation/color'
import type { GardenOverlay } from '../../simulation/ecosystem/overlay'
import type { SoilGrid } from '../../simulation/ecosystem/soilKernel'
import { OVERLAYS, type OverlayDef } from '../soil/palette'

/** The garden view's overlays, in the colours of the Roots view's. */
export const GARDEN_OVERLAYS: Record<GardenOverlay, OverlayDef> = {
  water: { ...OVERLAYS.moisture, hint: 'Pore water as a share of the open pore space, in the soil every plant shares.' },
  uptake: {
    ...OVERLAYS.uptake,
    hint: 'Where roots are drawing water now. Where two root systems overlap, both draw on the same cells.',
  },
  minerals: {
    ...OVERLAYS.calcite,
    label: 'Calcium',
    ticks: ['none', 'fresh soil', '2 ×'],
    hint: 'Calcium the roots can get at. Weathering makes it slowly; roots and leaching take it away.',
  },
}
export const GARDEN_OVERLAY_IDS = Object.keys(GARDEN_OVERLAYS) as GardenOverlay[]

/** Most cells {@link exposedCells} can return: the top and the four sides, uncut. */
export const maxExposed = ({ nx, nz, nk }: SoilGrid) => nx * nz + 2 * (nx + nz) * nk

/**
 * The cells of the block that show, when everything in front of row `keep` is cut away: the top,
 * the back, the two ends and the section. (Its underside is never in view.) Indices in kernel order.
 */
export function exposedCells({ nx, nz, nk }: SoilGrid, keep: number): Uint32Array {
  const rows = Math.max(1, Math.min(nz, Math.round(keep)))
  const out = new Uint32Array(maxExposed({ nx, nz, nk }))
  let n = 0
  for (let k = 0; k < nk; k++) {
    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < nx; x++) {
        if (k === 0 || x === 0 || x === nx - 1 || z === 0 || z === rows - 1) out[n++] = (k * nz + z) * nx + x
      }
    }
  }
  return out.slice(0, n)
}

const ramps = new Map<GardenOverlay, Uint8Array>()

/** The overlay's ramp as 256 sRGB triples: a cell's byte indexes it. */
export function overlayRamp(overlay: GardenOverlay): Uint8Array {
  let ramp = ramps.get(overlay)
  if (!ramp) {
    ramp = new Uint8Array(256 * 3)
    for (let i = 0; i < 256; i++) {
      const hex = parseInt(rampColor(GARDEN_OVERLAYS[overlay].stops, i / 255).slice(1), 16)
      ramp.set([hex >> 16, (hex >> 8) & 255, hex & 255], i * 3)
    }
    ramps.set(overlay, ramp)
  }
  return ramp
}
