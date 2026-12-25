/**
 * One step's working copy of the world. Systems run in order over a single
 * draft, each reading what the ones before it wrote; `commit` turns it into the
 * next world. The input world (`draft.world`) is never written — anything a
 * system changes is a copy the draft made, or a list the draft started empty.
 */

import { activeEffectors, stepAbilities, type AbilityStates } from '../abilities'
import { effectiveImmunity } from '../bfdSwitch'
import { emptyTally, forkRng, LOG_LIMIT } from '../entities'
import type { EffectorFlags, HostState } from '../hostImmunity'
import type { Rng } from '../math'
import { resolveModifiers, type Modifiers } from '../modifiers'
import type { BehaviourState } from '../behaviour/state'
import type { Agent, Cyst, EventKind, HostCell, Oocyst, ParasiteConfig, ParasiteWorld, SimEvent, Tally } from '../model'
import type { Clocks } from '../stages'

export interface Draft {
  /** The world being stepped, as it was. Read it for "before this step" values; never write it. */
  readonly world: ParasiteWorld
  /** Species preset and challenge modifiers, folded together. */
  readonly mods: Modifiers
  /**
   * What the host feels this step: the strain's carried effector genes AND the
   * abilities that are actually secreting. Never `cfg.effectors` on its own —
   * that is the genotype, not the current secretion (`abilities.ts`).
   */
  readonly effectors: EffectorFlags
  /** Immune control as the host's fields stand, 0–1. */
  readonly immunity: number
  /**
   * What the BFD switch is told about host control. Raw field levels are near
   * zero in a naive host, which is *not* the immune collapse that releases the
   * latch — so the floor stays above the reactivation threshold until the host
   * has genuinely lost control (`host.collapsed`).
   */
  readonly hostControl: number
  readonly lesionHours: number
  readonly actionSeconds: number
  /** The world's generator, forked: the order systems draw from it is part of the sim. */
  readonly rng: Rng
  /** The abilities the *next* step sees; this step runs on what was active during it. */
  readonly abilities: AbilityStates

  host: HostState
  cells: HostCell[]
  cysts: Cyst[]
  oocysts: Oocyst[]
  /** Extracellular parasites so far this step. */
  agents: Agent[]
  /** Parasites freed or drawn from the pool this step, waiting to join `agents`. */
  spawned: Agent[]
  overflow: number
  gutCycles: number
  oocystsReady: number
  tally: Tally
  log: SimEvent[]
  nextId: number
  lysedThisStep: number
  /** The arena, or null while the behavioural layer is off. */
  behaviour: BehaviourState | null
  /**
   * A cat ate the carrier and the `predation` transition allowed it. `stepWorld`
   * reads this after `commit` and applies `enterFelidGut` to the committed
   * world — a system cannot replace a whole world, and this is the one event
   * that has to.
   */
  predation: boolean
}

/** A system is one stage of the step. */
export type System = (draft: Draft, cfg: ParasiteConfig, clocks: Clocks, rng: Rng) => void

export function createDraft(world: ParasiteWorld, cfg: ParasiteConfig, clocks: Clocks): Draft {
  const inHost = world.compartment !== 'environment'
  const immunity = effectiveImmunity(world.host.fields.ifnGamma, world.host.fields.irg)
  return {
    world,
    mods: resolveModifiers(cfg.species, cfg.modifiers),
    effectors: activeEffectors(cfg.effectors, world.abilities),
    immunity,
    hostControl: world.host.collapsed ? 0 : Math.max(immunity, 0.2),
    lesionHours: world.lesionHours + clocks.lesion,
    actionSeconds: world.actionSeconds + clocks.action,
    rng: forkRng(world),
    abilities: stepAbilities(world.abilities, clocks.lesion),

    host: world.host,
    // the soil only weathers oocysts: the old host's cells and cysts pass through untouched
    cells: inHost ? world.cells.map((c) => ({ ...c, pv: c.pv ? { ...c.pv } : null })) : world.cells,
    cysts: inHost ? world.cysts.map((c) => ({ ...c })) : world.cysts,
    oocysts: world.oocysts,
    agents: [],
    spawned: [],
    overflow: world.overflow,
    gutCycles: world.gutCycles,
    oocystsReady: world.oocystsReady,
    tally: { ...emptyTally(), ...pickCumulative(world.tally) },
    log: world.log.slice(),
    nextId: world.nextId,
    lysedThisStep: 0,
    behaviour: world.behaviour,
    predation: false,
  }
}

export function logEvent(d: Draft, kind: EventKind, text: string): void {
  d.log.push({ id: d.nextId++, hour: d.lesionHours, kind, text })
  if (d.log.length > LOG_LIMIT) d.log.splice(0, d.log.length - LOG_LIMIT)
}

export function commit(d: Draft): ParasiteWorld {
  const { world, rng, lesionHours, actionSeconds, abilities, tally, log, nextId } = d
  if (world.compartment === 'environment') {
    return {
      ...world,
      rng,
      lesionHours,
      actionSeconds,
      abilities,
      oocysts: d.oocysts,
      tally,
      log,
      nextId,
      justPassaged: false,
      behaviour: d.behaviour,
    }
  }
  return {
    rng,
    compartment: world.compartment,
    lesionHours,
    actionSeconds,
    host: d.host,
    abilities,
    agents: d.agents,
    cells: d.cells,
    cysts: d.cysts,
    oocysts: d.oocysts,
    overflow: d.overflow,
    gutCycles: d.gutCycles,
    oocystsReady: d.oocystsReady,
    tally,
    log,
    nextId,
    justPassaged: false,
    behaviour: d.behaviour,
  }
}

/** The tallies that accumulate over a run; the rest are recounted every step. */
function pickCumulative(t: Tally) {
  return {
    lyticCycles: t.lyticCycles,
    conversions: t.conversions,
    reactivations: t.reactivations,
    failedInvasions: t.failedInvasions,
    clearances: t.clearances,
    oocystsShed: t.oocystsShed,
    peakLoad: t.peakLoad,
    cellsLysed: t.cellsLysed,
  }
}
