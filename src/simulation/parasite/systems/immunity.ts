/**
 * The host's side of the step: stripping vacuoles, killing parasites caught
 * outside a cell, thinning the overflow pool and moving the immune fields on.
 */

import { fires, clamp01, type Rng } from '../math'
import { NICHE_DEFS, stepHost } from '../hostImmunity'
import type { Agent, HostCell, Pv } from '../model'
import { logEvent, type Draft, type System } from './draft'
import { countLoad } from './tally'

/**
 * IRG-driven clearance of a vacuole — the ROP18/ROP5 shield is already folded
 * into the cell's `pressure`. True if the vacuole is gone.
 */
export function clearVacuole(d: Draft, cell: HostCell, pv: Pv, dtH: number, rng: Rng): boolean {
  if (!(cell.pressure > 0.25 && fires(rng, cell.pressure * 0.75, dtH))) return false
  d.tally.clearances++
  logEvent(d, 'clearance', `IRG stripped a vacuole in ${NICHE_DEFS[cell.niche].name.toLowerCase()} (${pv.parasites} lost).`)
  cell.pv = null
  cell.state = 'healthy'
  return true
}

/**
 * Extracellular parasites are the most exposed: ROS/NO kill them outright,
 * unless a junction is already being built.
 */
export function killedOutside(d: Draft, agent: Agent, dtH: number, rng: Rng): boolean {
  const { fields } = d.world.host
  const exposure = clamp01(fields.ros * 0.6 + fields.no * 0.5)
  return agent.mj === null && exposure > 0.1 && fires(rng, exposure * 1.4, dtH)
}

/** The overflow pool is still cleared by immunity, just not drawn. */
export function clearOverflow(d: Draft, dtH: number): void {
  if (d.overflow > 0) {
    const kill = d.overflow * clamp01(d.immunity * 0.35) * clamp01(dtH * 0.2)
    d.overflow = Math.max(0, d.overflow - kill)
  }
}

/** The immune fields, host health and collapse respond to this step's load and lysis. */
export const hostResponse: System = (d, cfg, clocks) => {
  d.host = stepHost(
    { ...d.world.host, immunosuppression: cfg.immunosuppression },
    {
      load: countLoad(d).load,
      lysedThisStep: d.lysedThisStep,
      effectors: d.effectors,
      dtHours: clocks.lesion,
    },
  )
  if (d.host.health <= 0 && d.world.host.health > 0) {
    logEvent(d, 'host', 'Host died — acute toxoplasmosis.')
  }
  if (d.host.collapsed && !d.world.host.collapsed) {
    logEvent(d, 'host', 'Adaptive immunity has collapsed. Cysts can reactivate.')
  }
}
