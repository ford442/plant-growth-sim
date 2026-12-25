/** The latency switch in a vacuole: BFD1 under stress, then the walled-off cyst. */

import { isCommitted, stepBfd } from '../bfdSwitch'
import { NICHE_DEFS, parasiteStress } from '../hostImmunity'
import { MAX_CYSTS, type HostCell, type ParasiteConfig, type Pv } from '../model'
import { cystDiameter, cystWallThickness } from '../stages'
import { logEvent, type Draft } from './draft'

export function stepVacuoleSwitch(d: Draft, cfg: ParasiteConfig, cell: HostCell, pv: Pv, dtH: number): void {
  const stress = parasiteStress(d.world.host, cell.niche, cfg.stress, d.effectors)
  pv.bfd = stepBfd(pv.bfd, {
    stress,
    dtHours: dtH,
    deltaBfd1: d.mods.deltaBfd1,
    immunity: d.hostControl,
    lockedLatency: d.mods.lockedLatency,
  })

  // Encystment is an intermediate-host phenomenon. In the felid gut the
  // parasite runs schizogony and then the sexual cycle instead, so stress
  // there must not divert it into a tissue cyst.
  const canEncyst = d.world.compartment === 'intermediateTissue'
  const committing = canEncyst && isCommitted(pv.bfd)
  if (committing && !pv.converting) {
    pv.converting = true
    d.tally.conversions++
    logEvent(d, 'conversion', `BFD1 translation opened under stress ${(stress * 100).toFixed(0)}% — vacuole converting to a cyst.`)
  }
}

/**
 * A converted, latched vacuole becomes a tissue cyst and leaves the lytic cycle.
 * True if the vacuole is gone.
 */
export function wallOffCyst(d: Draft, cell: HostCell, pv: Pv): boolean {
  if (!(pv.converting && pv.bfd.locked && pv.parasites >= 2)) return false
  if (d.cysts.length < MAX_CYSTS) {
    d.cysts.push({
      id: d.nextId++,
      niche: cell.niche,
      pos: cell.pos,
      diameter: cystDiameter(pv.parasites),
      wall: cystWallThickness(pv.parasites),
      bradyzoites: pv.parasites,
      ageHours: 0,
      bfd: pv.bfd,
      divisionTimer: 0,
      intact: true,
    })
    logEvent(d, 'conversion', `Tissue cyst walled off in ${NICHE_DEFS[cell.niche].name.toLowerCase()} (${pv.parasites} bradyzoites).`)
  }
  cell.pv = null
  cell.state = 'healthy'
  return true
}
