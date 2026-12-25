/**
 * The egress cascade of one vacuole and what comes out of it: freed parasites,
 * gametes in the felid gut, or a Δplp1 vacuole destroyed with its cell.
 */

import { egressComplete, egressTrapped, shouldTriggerEgress, stepEgress } from '../egress'
import { makeAgent, randomDirection } from '../entities'
import { addV, scaleV, type Rng } from '../math'
import { MAX_AGENTS, type HostCell, type ParasiteConfig, type Pv } from '../model'
import { PV_CAPACITY } from '../stages'
import { logEvent, type Draft } from './draft'

/** The cell bursts: it is left lysed, to regenerate later. */
function lyse(d: Draft, cell: HostCell): void {
  cell.state = 'lysed'
  cell.lysedHours = 0
  cell.pv = null
  d.lysedThisStep++
}

export function runEgress(d: Draft, cfg: ParasiteConfig, cell: HostCell, pv: Pv, dtA: number, rng: Rng): void {
  const triggered =
    cfg.forceEgress ||
    (!pv.converting && shouldTriggerEgress(pv.parasites, PV_CAPACITY, cell.pressure, cfg.stress.starvation))
  pv.egress = stepEgress(pv.egress, {
    dtSeconds: dtA,
    triggered,
    deltaPlp1: d.mods.deltaPlp1,
    pressure: cell.pressure,
    rng,
  })

  if (egressComplete(pv.egress)) {
    release(d, cell, pv.parasites, rng)
    return
  }

  if (egressTrapped(pv.egress) && pv.egress.inflammation >= 1) {
    // Δplp1: the host destroys the cell and the parasites with it, and gets
    // an earlier protective response for its trouble (research §10).
    lyse(d, cell)
    logEvent(d, 'clearance', 'Δplp1 vacuole destroyed by host inflammation — no parasites escaped.')
  }
}

function release(d: Draft, cell: HostCell, freed: number, rng: Rng): void {
  const { compartment } = d.world

  // Felid gut: after a couple of rounds of schizogony the merozoites
  // differentiate into micro/macrogametes instead of reinvading. The
  // zygotes that follow are the oocysts the cat will shed.
  if (compartment === 'felidGut') {
    d.gutCycles++
    if (d.gutCycles >= 2) {
      d.oocystsReady += freed
      lyse(d, cell)
      d.tally.lyticCycles++
      logEvent(d, 'passage', `Gametogony in the felid gut — ${freed} merozoites became gametes, then zygotes.`)
      return
    }
  }

  for (let i = 0; i < freed; i++) {
    if (d.world.agents.length + d.spawned.length < MAX_AGENTS) {
      const dir = randomDirection(rng)
      d.spawned.push(
        makeAgent(d.nextId++, compartment === 'felidGut' ? 'merozoite' : 'tachyzoite', addV(cell.pos, scaleV(dir, cell.radius + 1)), rng),
      )
    } else {
      d.overflow++
    }
  }
  lyse(d, cell)
  d.tally.lyticCycles++
  logEvent(d, 'egress', `TgPLP1 pores breached a vacuole — ${freed} parasites egressed.`)
}
