/** The soil slice's grid: SOIL_COLS × SOIL_ROWS cells, row-major, centred under the stem. */

export const SOIL_COLS = 24
export const SOIL_ROWS = 16
export const SOIL_WIDTH = 4.8 // m
export const SOIL_DEPTH = 2.4 // m
export const CELL_W = SOIL_WIDTH / SOIL_COLS // 0.2 m
export const CELL_H = SOIL_DEPTH / SOIL_ROWS // 0.15 m
export const SOIL_CELLS = SOIL_COLS * SOIL_ROWS

export const cellIndex = (col: number, row: number) => row * SOIL_COLS + col
/** Horizontal cell centre, m (0 = under the stem). */
export const cellX = (col: number) => (col + 0.5) * CELL_W - SOIL_WIDTH / 2
/** Cell centre depth below the surface, m. */
export const cellZ = (row: number) => (row + 0.5) * CELL_H
