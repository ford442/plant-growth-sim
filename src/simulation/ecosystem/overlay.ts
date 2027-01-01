/** The shared soil as one byte a cell: what the garden view colours its voxels by (pure). */
import type { SoilProfileId } from '../SoilField'
import type { EcosystemState } from './ecosystem'
import type { SoilGrid } from './soilKernel'
import { normalSolute, porosityField } from './volume'

/** `water`: share of the pores that is full. `uptake`: what roots drew in the last soil step. `minerals`: calcium the roots can get at. */
export type GardenOverlay = 'water' | 'uptake' | 'minerals'

/** What can be read out of it: an overlay, or `surface`, the water of the top layer alone (what the ground is darkened by). */
export type GardenReading = GardenOverlay | 'surface'

export interface GardenField {
  overlay: GardenReading
  grid: SoilGrid
  /** 0–255 per cell, in the kernel's order (x fastest, then z, then down); of a `surface`, the first layer only. */
  cells: Uint8Array<ArrayBuffer>
  /** Soil steps so far when it was read. */
  settled: number
}

export function readGardenField(eco: EcosystemState, profile: SoilProfileId, overlay: GardenReading): GardenField {
  const { grid, fields, seed, settled } = eco
  const n = overlay === 'surface' ? grid.nx * grid.nz : fields.water.length
  const cells = new Uint8Array(n)
  if (overlay === 'water' || overlay === 'surface') {
    const pore = porosityField(grid, profile, seed)
    for (let i = 0; i < n; i++) cells[i] = Math.min(255, (255 * fields.water[i]) / pore[i])
  } else if (overlay === 'minerals') {
    const full = 2 * normalSolute(profile) // fresh ground is halfway
    for (let i = 0; i < n; i++) cells[i] = Math.min(255, (255 * fields.solute[i]) / full)
  } else {
    let most = 0
    for (let i = 0; i < n; i++) if (fields.uptake[i] > most) most = fields.uptake[i]
    // (the square root keeps fine roots visible beside the crowded ones)
    if (most > 0) for (let i = 0; i < n; i++) cells[i] = 255 * Math.sqrt(fields.uptake[i] / most)
  }
  return { overlay, grid, cells, settled }
}
