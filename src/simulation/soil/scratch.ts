/**
 * Scratch space for one `stepSoil` call. `stepSoil` is synchronous and never
 * re-enters itself, so these are allocated once at module load and reused by
 * every call, whichever individual's soil it is stepping: nothing in them
 * survives a call (each buffer is filled before it is read — `scratch.test.ts`
 * poisons them to prove it), and nothing returned from `stepSoil` aliases them.
 */

import { SOIL_CELLS } from './grid'

export const scratch = {
  cap: new Float64Array(SOIL_CELLS), // open pore fraction per cell, valid for the water phase of a substep
  dw: new Float64Array(SOIL_CELLS), // capillary water exchange
  dsi: new Float64Array(SOIL_CELLS),
  dca: new Float64Array(SOIL_CELLS),
  pot: new Float64Array(SOIL_CELLS), // root uptake potential
  pco2: new Float64Array(SOIL_CELLS),
  sat: new Float64Array(SOIL_CELLS), // water ÷ open pore fraction, per cell
  cSi: new Float64Array(SOIL_CELLS), // dissolved concentrations at the start of the capillary pass
  cCa: new Float64Array(SOIL_CELLS),
  nodule: new Int32Array(SOIL_CELLS), // index into the nodule list per cell, −1 for none
}
