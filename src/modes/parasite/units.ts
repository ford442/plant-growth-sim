import type { ParasiteViewScale } from '../../simulation/scales'

/** World units per micrometre, per view. */
export const UNIT: Record<ParasiteViewScale, number> = {
  environment: 0.075,
  // the field is metres, not micrometres: 40 m of arena across ~24 world units
  field: 0.6,
  tissue: 0.105,
  // 1 µm = 0.05 units: a 15 µm host cell is 0.75 units, a 70 µm cyst 3.5, a 7 µm bradyzoite 0.35
  slice: 0.05,
  cell: 0.17,
  organelle: 1,
  sandbox: 0.12,
}
