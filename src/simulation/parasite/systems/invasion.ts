/** A parasite building its moving junction into a host cell. */

import { createEgressState } from '../egress'
import { NICHE_DEFS } from '../hostImmunity'
import { tractionForce } from '../glideosome'
import { invasionFailed, invasionSucceeded, stepInvasion, type MjState } from '../invasion'
import type { Rng } from '../math'
import type { Agent } from '../model'
import { logEvent, type Draft } from './draft'

/**
 * Advances `agent`'s junction. True if the parasite is still loose afterwards;
 * false once it has become a vacuole or died in the attempt.
 */
export function advanceJunction(d: Draft, agent: Agent, junction: MjState, dtA: number, rng: Rng): boolean {
  const traction = tractionForce(agent.glide)
  const cell = d.cells.find((c) => c.id === junction.cellId)
  const mj = stepInvasion(junction, {
    dtSeconds: dtA,
    traction,
    pressure: cell?.pressure ?? 0,
    rng,
    deltaMic2: d.mods.deltaMic2,
  })
  agent.mj = mj

  if (invasionSucceeded(mj)) {
    if (cell && cell.state === 'healthy') {
      cell.state = 'invaded'
      cell.pv = {
        parasites: 1,
        divisionTimer: 0,
        bfd: agent.bfd,
        egress: createEgressState(),
        converting: false,
        generations: 0,
      }
      logEvent(d, 'invasion', `Moving junction completed — PV formed in ${NICHE_DEFS[cell.niche].name.toLowerCase()}.`)
      return false // the agent is now the vacuole
    }
    agent.mj = null
  } else if (invasionFailed(mj)) {
    d.tally.failedInvasions++
    if (mj.failure === 'hostResisted') return false // killed during the attempt
    agent.mj = null
  }
  return true
}
