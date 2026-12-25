/**
 * The working copy one `stepSoil` call builds the next state in. The phases
 * (water, minerals, nodules, roots) run over it in turn each substep. Running
 * totals are added to in place, cell by cell: summing a phase on its own and
 * adding that would round differently.
 */

import type { SoilNodule } from './state'

export interface SoilWork {
  // fields of the state being built; `stepSoil` owns these arrays
  water: Float64Array
  silica: Float64Array
  calcium: Float64Array
  exchange: Float64Array
  cementSi: Float64Array
  cementCa: Float64Array
  /** mm drawn from each cell over the step → `uptakeField`. */
  cellUptake: Float64Array
  /** Root density the phases read: the incoming state's until the first substep has grown its own. */
  roots: Float64Array
  /** Copied only when a nodule changes (`ownNodules`). */
  nodules: SoilNodule[]
  ownsNodules: boolean
  rng: number
  nextId: number
  temperature: number
  sumDemand: number
  sumUptake: number
  sumEvap: number
  sumDrain: number
  leachedSilica: number
  leachedCalcium: number
  /** Canopy width in columns, for per-area diagnostics. */
  canopy: number
  supply: number
}
