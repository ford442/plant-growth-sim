/** Endodyogeny inside a vacuole — far slower once it is converting to a cyst. */

import type { Pv } from '../model'
import { BRADYZOITE_DIVISION_HOURS, ENDODYOGENY_HOURS, PV_CAPACITY } from '../stages'

export function replicate(pv: Pv, dtH: number): void {
  const period = pv.converting ? BRADYZOITE_DIVISION_HOURS : ENDODYOGENY_HOURS
  pv.divisionTimer += dtH
  while (pv.divisionTimer >= period && pv.parasites < PV_CAPACITY * 2) {
    pv.divisionTimer -= period
    pv.parasites = Math.min(PV_CAPACITY * 2, pv.parasites * 2)
    pv.generations++
  }
}
