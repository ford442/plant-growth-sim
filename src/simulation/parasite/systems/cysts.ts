/** Tissue cysts: the latch, slow bradyzoite division, and rupture once immunity has collapsed. */

import { canReactivate, stepBfd } from '../bfdSwitch'
import { makeAgent, randomDirection } from '../entities'
import { NICHE_DEFS, parasiteStress } from '../hostImmunity'
import { addV, scaleV, type Rng } from '../math'
import { MAX_AGENTS, type Cyst } from '../model'
import { BRADYZOITE_DIVISION_HOURS, CYST_MAX_BRADYZOITES, cystDiameter, cystWallThickness } from '../stages'
import { logEvent, type Draft, type System } from './draft'

/** Bradyzoites keep dividing slowly, logistically approaching the cap. */
function grow(cyst: Cyst, dtH: number): void {
  if (!(cyst.intact && cyst.bradyzoites < CYST_MAX_BRADYZOITES)) return
  const fill = cyst.bradyzoites / CYST_MAX_BRADYZOITES
  cyst.divisionTimer += dtH * (1 - fill * 0.85)
  while (cyst.divisionTimer >= BRADYZOITE_DIVISION_HOURS && cyst.bradyzoites < CYST_MAX_BRADYZOITES) {
    cyst.divisionTimer -= BRADYZOITE_DIVISION_HOURS
    cyst.bradyzoites = Math.min(CYST_MAX_BRADYZOITES, Math.round(cyst.bradyzoites * 1.6))
  }
  cyst.diameter = cystDiameter(cyst.bradyzoites)
  cyst.wall = cystWallThickness(cyst.bradyzoites)
}

function rupture(d: Draft, cyst: Cyst, rng: Rng): void {
  cyst.intact = false
  d.tally.reactivations++
  const released = Math.min(12, Math.max(2, Math.round(cyst.bradyzoites * 0.05)))
  for (let i = 0; i < released; i++) {
    if (d.agents.length < MAX_AGENTS) {
      const dir = randomDirection(rng)
      d.agents.push(makeAgent(d.nextId++, 'tachyzoite', addV(cyst.pos, scaleV(dir, cyst.diameter * 0.6)), rng))
    } else d.overflow++
  }
  logEvent(
    d,
    'reactivation',
    `Immunity collapsed — cyst ruptured in ${NICHE_DEFS[cyst.niche].name.toLowerCase()}, ${released} recrudescent tachyzoites.`,
  )
}

export const cysts: System = (d, cfg, clocks, rng) => {
  const dtH = clocks.lesion
  for (const cyst of d.cysts) {
    cyst.ageHours += dtH
    const stress = parasiteStress(d.world.host, cyst.niche, cfg.stress, d.effectors)
    cyst.bfd = stepBfd(cyst.bfd, {
      stress,
      dtHours: dtH,
      immunity: d.hostControl,
      lockedLatency: d.mods.lockedLatency,
      deltaBfd1: d.mods.deltaBfd1,
    })

    grow(cyst, dtH)

    // reactivation: only once immunity has collapsed
    if (cyst.intact && canReactivate(cyst.bfd, d.hostControl, d.mods.lockedLatency)) rupture(d, cyst, rng)
  }
}
