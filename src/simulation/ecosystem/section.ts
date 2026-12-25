/** Cuts through the shared soil for the views that draw a slice of it (pure). */
import { CELL_H, SOIL_CELLS, SOIL_COLS, SOIL_ROWS, cellIndex, cellX, type SoilState } from '../SoilField'
import { gridColumn, layerHeight } from './volume'
import type { EcosystemState } from './ecosystem'

/**
 * The water of a plant's soil slice, read from the volume along the plane through its stem. Cement
 * the slice has grown keeps the water out of the pores it fills. The volume has no soil beyond its
 * edge; the slice repeats the last column there.
 */
export function sliceWater(eco: Pick<EcosystemState, 'grid' | 'fields'>, at: { x: number; z: number }, slice: Pick<SoilState, 'cementSilica' | 'cementCalcite'>): Float64Array {
  const { grid, fields } = eco
  const out = new Float64Array(SOIL_CELLS)
  const layer = grid.nx * grid.nz
  const row0 = gridColumn(at.z, grid.nz) * grid.nx
  const h = layerHeight(grid)
  for (let col = 0; col < SOIL_COLS; col++) {
    const x = row0 + gridColumn(at.x + cellX(col), grid.nx)
    for (let row = 0; row < SOIL_ROWS; row++) {
      // the layers whose middle is in this row (at least one)
      const from = Math.min(grid.nk - 1, Math.floor((row * CELL_H) / h + 1e-6))
      const to = Math.max(from + 1, Math.min(grid.nk, Math.floor(((row + 1) * CELL_H) / h + 1e-6)))
      let sum = 0
      for (let k = from; k < to; k++) sum += fields.water[k * layer + x]
      const i = cellIndex(col, row)
      out[i] = Math.min(sum / (to - from), Math.max(0.02, 1 - slice.cementSilica[i] - slice.cementCalcite[i]))
    }
  }
  return out
}
