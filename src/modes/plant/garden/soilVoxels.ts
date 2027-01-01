/** Which cells of the shared soil can be seen, and what colour they are (pure; `SoilBlock.tsx` draws them). */
import { Color } from 'three'
import { rampColor } from '../../../simulation/color'
import type { GardenOverlay } from '../../../simulation/ecosystem/overlay'
import { hash01 } from '../../../simulation/LSystem'
import type { SoilProfileId } from '../../../simulation/SoilField'
import { WET_SOIL, soilAt, soilWetness } from '../drawing/soilLook'
import type { SoilGrid } from '../../../simulation/ecosystem/soilKernel'
import { GARDEN_WIDTH } from '../../../simulation/ecosystem/volume'
import { OVERLAYS, SAFE_STOPS, type OverlayDef, type SoilOverlay } from '../soil/palette'
import { m } from '../../../i18n'

/** The garden view's overlays, in the colours of the Roots view's. */
export const GARDEN_OVERLAYS: Record<GardenOverlay, OverlayDef> = {
  water: { ...OVERLAYS.moisture, hint: m.garden.waterOverlayHint },
  uptake: { ...OVERLAYS.uptake, hint: m.garden.uptakeOverlayHint },
  minerals: { ...OVERLAYS.calcite, label: m.overlays.calcium.label, ticks: m.overlays.calcium.ticks, hint: m.garden.calciumOverlayHint },
}
export const GARDEN_OVERLAY_IDS = Object.keys(GARDEN_OVERLAYS) as GardenOverlay[]

/** Rows of the block left standing when `cut` (0–1) of it is taken off the front. */
export const keptRows = ({ nz }: SoilGrid, cut: number) => Math.max(1, Math.round(nz * (1 - cut)))
/** Where its front face then is, metres from the middle (+z is the front). */
export const frontOf = (grid: SoilGrid, cut: number) => (keptRows(grid, cut) / grid.nz) * GARDEN_WIDTH - GARDEN_WIDTH / 2

/** Most cells {@link exposedCells} can return: the top and the four sides, uncut. */
export const maxExposed = ({ nx, nz, nk }: SoilGrid) => nx * nz + 2 * (nx + nz) * nk

/**
 * The cells of the block that show, when everything in front of row `keep` is cut away: the top,
 * the back, the two ends and the section. (Its underside is never in view.) Indices in kernel order.
 * Without `top`, the faces alone: something else covers them.
 */
export function exposedCells({ nx, nz, nk }: SoilGrid, keep: number, top = true): Uint32Array {
  const rows = Math.max(1, Math.min(nz, Math.round(keep)))
  const out = new Uint32Array(maxExposed({ nx, nz, nk }))
  let n = 0
  for (let k = 0; k < nk; k++) {
    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < nx; x++) {
        if ((top && k === 0) || x === 0 || x === nx - 1 || z === 0 || z === rows - 1) out[n++] = (k * nz + z) * nx + x
      }
    }
  }
  return out.slice(0, n)
}

/** The soil-slice overlay whose colour-safe ramp each garden overlay borrows. */
const SAFE_AS: Record<GardenOverlay, SoilOverlay> = { water: 'moisture', uptake: 'uptake', minerals: 'calcite' }

export const gardenStops = (overlay: GardenOverlay, safe: boolean): [number, string][] =>
  safe ? SAFE_STOPS[SAFE_AS[overlay]] : GARDEN_OVERLAYS[overlay].stops

/** How much two neighbouring cells of bare soil differ in brightness. */
const MOTTLE = 0.3

/** Bare soil in linear RGB, into `out` at `at`: `depth` metres down with `water` (share of the pores) in it. */
export function writeSoilColor(profile: SoilProfileId, depth: number, water: number, cell: number, out: Float32Array, at: number): void {
  const key = `${profile}:${depth.toFixed(3)}`
  let dry = soils.get(key)
  if (!dry) {
    const c = new Color(soilAt(profile, depth))
    soils.set(key, (dry = [c.r, c.g, c.b]))
  }
  const lit = (1 - (1 - WET_SOIL) * soilWetness(water)) * (1 + MOTTLE * (hash01(cell) - 0.5))
  for (let k = 0; k < 3; k++) out[at + k] = dry[k] * lit
}
const soils = new Map<string, [number, number, number]>()

const ramps = new Map<string, Uint8Array>()

/** The overlay's ramp as 256 sRGB triples: a cell's byte indexes it. */
export function overlayRamp(overlay: GardenOverlay, safe = false): Uint8Array {
  const key = `${overlay}${safe ? ':safe' : ''}`
  let ramp = ramps.get(key)
  if (!ramp) {
    ramp = new Uint8Array(256 * 3)
    for (let i = 0; i < 256; i++) {
      const hex = parseInt(rampColor(gardenStops(overlay, safe), i / 255).slice(1), 16)
      ramp.set([hex >> 16, (hex >> 8) & 255, hex & 255], i * 3)
    }
    ramps.set(key, ramp)
  }
  return ramp
}
