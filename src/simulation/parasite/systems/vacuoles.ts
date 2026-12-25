/**
 * Host cells and their vacuoles. Each cell goes through its whole chain —
 * pressure, clearance, latency switch, replication, encystment, egress — before
 * the next one starts, so the random draws keep their order.
 */

import { vacuolePressure } from '../hostImmunity'
import { CELL_REGEN_HOURS, type HostCell } from '../model'
import { stepVacuoleSwitch, wallOffCyst } from './bradyzoite'
import type { System } from './draft'
import { runEgress } from './egress'
import { clearVacuole } from './immunity'
import { replicate } from './replication'

/** A lysed cell is replaced by regenerated tissue after a while. */
function regenerate(cell: HostCell, dtH: number): void {
  cell.lysedHours += dtH
  if (cell.lysedHours >= CELL_REGEN_HOURS) {
    cell.state = 'healthy'
    cell.lysedHours = 0
    cell.pv = null
  }
}

export const vacuoles: System = (d, cfg, clocks, rng) => {
  const dtH = clocks.lesion
  for (const cell of d.cells) {
    cell.pressure = vacuolePressure(d.world.host, cell.niche, d.effectors)

    if (cell.state === 'lysed') {
      regenerate(cell, dtH)
      continue
    }
    const pv = cell.pv
    if (!pv) continue

    if (clearVacuole(d, cell, pv, dtH, rng)) continue
    stepVacuoleSwitch(d, cfg, cell, pv, dtH)
    replicate(pv, dtH)
    if (wallOffCyst(d, cell, pv)) continue
    runEgress(d, cfg, cell, pv, clocks.action, rng)
  }
}
