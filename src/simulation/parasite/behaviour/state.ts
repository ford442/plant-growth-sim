/**
 * The arena's state, and how it is built.
 *
 * `ParasiteWorld.behaviour` is this or `null`. It is `null` whenever
 * `config.behaviour` is off, which is the default: every golden run and scripted
 * ending recorded before this layer existed plays byte for byte as it did,
 * because the system that steps this returns before it draws anything.
 */

import { nextRange, type Rng } from '../math'
import { createOdourField, depositOdour, inArena, vec2 } from './arena'
import { makeFelid, type FelidAgent } from './felid'
import { makeRodent, type RodentAgent } from './rodent'

/**
 * The arena settles on the **lesion gear**, in quarter-hour steps — not on a
 * clock of its own. Rodent movement is minutes-to-hours business, so stepping it
 * once per 0.015-hour fixed step would be 60 wasted passes a second; stepping it
 * on real time would be a third gear, which `docs/design/parasite-mode.md` §3
 * rules out. A settle therefore happens once every ~17 fixed steps, and which
 * step it lands on is a function of the lesion clock alone.
 */
export const BEHAVIOUR_STEP_HOURS = 0.25

/**
 * Settles run in one call before the rest is dropped. The same guard
 * `advanceClock` applies to plant steps: a pathological `clocks.lesion` must not
 * turn into an unbounded loop. At the fixed step this is never reached.
 */
export const MAX_SETTLES_PER_STEP = 8

/** Rodents an arena starts with. TUNING — enough to read as a population. */
export const ARENA_RODENTS = 24

/** Cats. TUNING — more than one so a territory can be avoided, few enough to track. */
export const ARENA_CATS = 2

/** Hours of marking a territory already carries when a run starts. TUNING. */
export const ODOUR_PRIOR_HOURS = 8

/**
 * Points around a territory the prior marking is laid at. TUNING — a cat marks
 * the ground it patrols, not the spot it happens to be standing on, and a
 * one-cell plume is far narrower than the range at which it hunts, so a rodent
 * reading only that would get no useful warning.
 */
export const ODOUR_PRIOR_POINTS = 48

/** Chance per settle that an uninfected rodent swallows oocysts, per viable oocyst. TUNING. */
export const INGEST_CHANCE_PER_OOCYST = 0.0016

export interface BehaviourState {
  /** Lesion hours banked toward the next settle, always < BEHAVIOUR_STEP_HOURS. */
  settleHours: number
  /** Settles run so far. The index the wander noise is drawn against. */
  settles: number
  rodents: RodentAgent[]
  cats: FelidAgent[]
  /** Cat odour, ODOUR_CELLS² cells, row-major. */
  odour: Float64Array
  /** The rodent that *is* the simulated intermediate host. */
  focalId: number
  /** Lesion hour the focal rodent was first taken by a cat, or null. */
  firstPredationHour: number | null
  /**
   * A cat ate the carrier **and the cysts in it reached the felid gut**. Being
   * eaten is not the same as transmitting: a carrier taken before any cyst was
   * infectious sets `firstPredationHour` and `focalDied`, not this.
   */
  transmitted: boolean
  /** Rodents taken by cats, focal or not. */
  predations: number
  /** Rodents that died of age — a dead end for whatever they carried. */
  deaths: number
  /** Arena rodents newly infected from the environment's oocysts. */
  reinfections: number
  /** The focal rodent died unpredated: the `rodentDeath` transition fired. */
  focalDied: boolean
  /** Set for one step when the focal rodent was taken, so the view can flash. */
  focalPredated: boolean
  nextId: number
}

/**
 * A fresh arena. Draws from `rng` in this order: every rodent (five draws each),
 * then every cat (four each). `createWorld` calls this **last**, after the host
 * cells and the inoculum, so a run with behaviour off has the draw sequence it
 * always had.
 */
export function createBehaviour(rng: Rng, firstId: number, rodents = ARENA_RODENTS, cats = ARENA_CATS): BehaviourState {
  const herd: RodentAgent[] = []
  for (let i = 0; i < rodents; i++) herd.push(makeRodent(firstId + i, rng))
  const pride: FelidAgent[] = []
  for (let i = 0; i < cats; i++) pride.push(makeFelid(firstId + rodents + i, rng))
  // the focal rodent starts away from its burrow, as an animal already out foraging
  if (herd.length > 0) herd[0].hunger = nextRange(rng, 0.55, 0.9)

  // Cats have been living here: lay their marks down before the first step, so
  // rodents have a gradient to read from the start rather than wandering blind
  // into a territory for the first few hours of every run.
  const odour = createOdourField()
  for (const cat of pride) {
    depositOdour(odour, cat.territory, ODOUR_PRIOR_HOURS)
    for (let i = 0; i < ODOUR_PRIOR_POINTS; i++) {
      // two turns of a spiral out to the patrol radius: the ground it walks
      const t = i / ODOUR_PRIOR_POINTS
      const a = t * Math.PI * 4
      const r = cat.range * (0.3 + 0.7 * t)
      depositOdour(
        odour,
        vec2(inArena(cat.territory.x + Math.cos(a) * r), inArena(cat.territory.z + Math.sin(a) * r)),
        ODOUR_PRIOR_HOURS,
      )
    }
  }

  return {
    settleHours: 0,
    settles: 0,
    rodents: herd,
    cats: pride,
    odour,
    focalId: herd.length > 0 ? herd[0].id : -1,
    firstPredationHour: null,
    transmitted: false,
    predations: 0,
    deaths: 0,
    reinfections: 0,
    focalDied: false,
    focalPredated: false,
    nextId: firstId + rodents + cats,
  }
}

/** The focal rodent, or null once it has been eaten or has died. */
export const focalRodent = (b: BehaviourState): RodentAgent | null =>
  b.rodents.find((r) => r.id === b.focalId) ?? null

/** Live rodents carrying enough of a burden to show the phenotype. */
export const infectedRodents = (b: BehaviourState): number =>
  b.rodents.reduce((n, r) => n + (r.alive && (r.infectedHours !== null || r.id === b.focalId) ? 1 : 0), 0)
