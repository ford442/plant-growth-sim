/** Recounts what is in the world at the end of a step. */

import { MATURE_CYST_BRADYZOITES, type Cyst } from '../model'
import type { NicheId } from '../hostImmunity'
import type { Draft, System } from './draft'

function countByNiche(cysts: Cyst[]): Record<NicheId, number> {
  const out = { skeletalMuscle: 0, cardiacMuscle: 0, retina: 0, cnsCortex: 0, cnsAmygdala: 0 }
  for (const c of cysts) if (c.intact) out[c.niche]++
  return out
}

/** Parasites alive in the host right now. */
export function countLoad(d: Draft): { intracellular: number; extracellular: number; load: number } {
  const intracellular = d.cells.reduce((n, c) => n + (c.pv?.parasites ?? 0), 0)
  const extracellular = d.agents.length
  return { intracellular, extracellular, load: extracellular + d.overflow + intracellular }
}

export const soilTally: System = (d) => {
  const { cysts } = d.world
  d.tally = {
    ...d.tally,
    extracellular: 0,
    intracellular: 0,
    overflow: 0,
    sporulatedOocysts: d.oocysts.filter((o) => o.sporulated).length,
    cysts: cysts.length,
    bradyzoitesInCysts: cysts.reduce((n, c) => n + c.bradyzoites, 0),
    matureCysts: cysts.filter((c) => c.bradyzoites >= MATURE_CYST_BRADYZOITES).length,
    cystsByNiche: countByNiche(cysts),
  }
}

export const hostTally: System = (d) => {
  const live = d.cysts.filter((c) => c.intact)
  const { intracellular, extracellular, load } = countLoad(d)
  d.tally = {
    ...d.tally,
    extracellular,
    overflow: Math.round(d.overflow),
    intracellular,
    cysts: live.length,
    matureCysts: live.filter((c) => c.bradyzoites >= MATURE_CYST_BRADYZOITES).length,
    bradyzoitesInCysts: live.reduce((n, c) => n + c.bradyzoites, 0),
    cystsByNiche: countByNiche(live),
    cellsLysed: d.host.cellsLysed,
    sporulatedOocysts: d.world.oocysts.filter((o) => o.sporulated).length,
    peakLoad: Math.max(d.tally.peakLoad, load),
  }
}
