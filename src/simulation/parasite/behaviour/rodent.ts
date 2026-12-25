/**
 * Rodent agents on the arena floor.
 *
 * One rodent is **focal**: it is the intermediate host the rest of the parasite
 * simulation already models cell by cell, and its cyst load is read straight out
 * of `world.cysts`. Every other rodent carries a reduced burden model — an
 * infection age and a plateau — because simulating 200 full tissue sims to draw
 * 200 dots would be absurd.
 *
 * Steering is wander + forage + flee, and the flee term is simply the odour
 * gradient scaled by `fearGain` (`manipulation.ts`). That one multiplier is the
 * whole mechanic: at 1 the rodent runs down the gradient, at 0 it ignores it, and
 * below 0 the same term carries it *up* the gradient toward the cat. Wander comes
 * from counter-based noise (`noise.ts`), not from the world's generator, so a
 * rodent's path never depends on how many other rodents were stepped first.
 *
 * Parameters: `docs/research/toxoplasma-gondii-parameters.md` §11A.5.
 */

import { clamp01, nextRange, TAU, type Rng } from '../math'
import { ARENA_HALF, inArena, odourAt, odourGradient, vec2, type Vec2 } from './arena'
import { hash01, hashSigned } from './noise'
import { EMPTY_LOAD, ratchetFear, type CystLoad } from './manipulation'

/** Cruising speed, metres per second. MEASURED — ordinary murine locomotion. */
export const RODENT_SPEED = 0.3

/** Metres covered per lesion hour at cruising speed. */
export const RODENT_METRES_PER_HOUR = RODENT_SPEED * 3600

/**
 * A rodent only spends part of an hour moving, the rest feeding, grooming and
 * underground. TUNING — without it a 0.3 m/s rodent crosses the whole arena
 * dozens of times an hour and the field view is a blur.
 */
export const RODENT_DUTY = 0.012

/** Lifespan in the arena, lesion days. TUNING — predation, not age, should end a run. */
export const RODENT_LIFESPAN_DAYS = 400
export const RODENT_LIFESPAN_SPREAD_DAYS = 120

/** Hunger per lesion hour away from the burrow, and how fast foraging settles it. TUNING. */
export const HUNGER_RISE = 0.05
export const HUNGER_FALL = 0.22

/** Hunger above which a rodent leaves its burrow to forage. TUNING. */
export const FORAGE_THRESHOLD = 0.5

/** How hard the odour gradient steers a rodent with intact aversion. TUNING. */
export const FLEE_GAIN = 6

/** Lesion hours a reduced-model infection takes to reach its cyst plateau. TUNING. */
export const BURDEN_RISE_HOURS = 24 * 14

/**
 * Weighted CNS cysts a non-focal rodent plateaus at. TUNING — enough to cross
 * `FEAR_HALF_MAX`, so an arena infection does produce the phenotype.
 */
export const BURDEN_PLATEAU = 3.2

export interface RodentAgent {
  id: number
  pos: Vec2
  /** Heading, radians in the arena plane. */
  heading: number
  /** Home burrow: the safe point it returns to when it is not hungry. */
  burrow: Vec2
  /** 0–1. Rises away from the burrow, falls while foraging. */
  hunger: number
  /**
   * Cat-odour aversion multiplier, 1 → intact, 0 → gone, < 0 → attraction. A
   * ratchet: `manipulation.ts` explains why it never rises again.
   */
  fearGain: number
  /**
   * The reduced burden model, for every rodent but the focal one. Lesion hours
   * since this rodent swallowed oocysts, or null if it is uninfected. The focal
   * rodent's load comes from `world.cysts` instead and this stays null.
   */
  infectedHours: number | null
  ageHours: number
  lifespanHours: number
  alive: boolean
}

/**
 * A new rodent. Draws five values from `rng`, in this order: burrow x, burrow z,
 * heading, lifespan, starting hunger.
 */
export function makeRodent(id: number, rng: Rng): RodentAgent {
  const burrow = vec2(nextRange(rng, -ARENA_HALF, ARENA_HALF) * 0.85, nextRange(rng, -ARENA_HALF, ARENA_HALF) * 0.85)
  return {
    id,
    pos: { ...burrow },
    heading: nextRange(rng, 0, TAU),
    burrow,
    hunger: 0,
    fearGain: 1,
    infectedHours: null,
    ageHours: 0,
    lifespanHours: (RODENT_LIFESPAN_DAYS + nextRange(rng, -1, 1) * RODENT_LIFESPAN_SPREAD_DAYS) * 24,
    alive: true,
  }
}

/**
 * The reduced model's cyst load: a saturating rise toward `BURDEN_PLATEAU`,
 * split between amygdala and the rest of the CNS in the 1.6 : 1 ratio Vyas 2007
 * measured (§11A.3). Fractional, because it stands for a population of cysts
 * rather than a list of them.
 */
export function reducedLoad(infectedHours: number | null): CystLoad {
  if (infectedHours === null || infectedHours <= 0) return EMPTY_LOAD
  const total = BURDEN_PLATEAU * (1 - Math.exp(-infectedHours / BURDEN_RISE_HOURS))
  // the 1.6 weighting is applied by `weightedCnsLoad`; split the raw count 1 : 2
  return { amygdala: total / 3, otherCns: (total * 2) / 3 }
}

/** Where this rodent is heading: its burrow when fed, a foraging patch when hungry. */
export function rodentTarget(r: RodentAgent, settle: number): Vec2 {
  if (r.hunger < FORAGE_THRESHOLD) return r.burrow
  // one patch per rodent per quarter-day of settles, so foraging wanders between visits
  const patch = Math.floor(settle / 24)
  const a = hash01(r.id, 0x9e37, patch) * TAU
  const d = (0.3 + 0.7 * hash01(r.id, 0x5f3a, patch)) * ARENA_HALF
  return vec2(inArena(r.burrow.x + Math.cos(a) * d), inArena(r.burrow.z + Math.sin(a) * d))
}

/** Scratch for one rodent's steering. Written in full before it is read. */
const gradient = vec2()

/**
 * Advance one rodent by `hours` of the lesion clock, in place. The caller owns
 * the object — `behaviourSystem` copies each rodent before stepping it, so the
 * world it was handed is untouched.
 *
 * `settle` is the arena's settle-step counter, which is what the wander noise is
 * indexed by: the same rodent at the same settle always steers the same way,
 * whatever else the world is doing.
 */
export function stepRodent(
  r: RodentAgent,
  odour: Float64Array,
  load: CystLoad,
  hours: number,
  settle: number,
): void {
  r.ageHours += hours
  r.fearGain = ratchetFear(r.fearGain, load)
  if (r.infectedHours !== null) r.infectedHours += hours

  const target = rodentTarget(r, settle)
  const toTarget = Math.atan2(target.z - r.pos.z, target.x - r.pos.x)
  const near = Math.hypot(target.x - r.pos.x, target.z - r.pos.z) < 1.5

  // hunger: foraging away from the burrow settles it, sitting at home builds it
  r.hunger = clamp01(r.hunger + (near && r.hunger >= FORAGE_THRESHOLD ? -HUNGER_FALL : HUNGER_RISE) * hours)

  // the three steering terms, as headings blended by weight
  const wander = hashSigned(r.id, 0x2545, settle) * 1.1
  odourGradient(odour, r.pos, gradient)
  const gradientLength = Math.hypot(gradient.x, gradient.z)
  // flee runs *down* the gradient; a negative fearGain turns the same term into approach
  const fleeHeading = Math.atan2(-gradient.z * r.fearGain, -gradient.x * r.fearGain)
  const fleeWeight = Math.min(1, gradientLength * FLEE_GAIN * Math.abs(r.fearGain))

  // blend headings as unit vectors, so the wrap at ±π cannot throw the average
  const hx =
    Math.cos(r.heading + wander * hours) * 0.35 +
    Math.cos(toTarget) * (1 - fleeWeight) +
    Math.cos(fleeHeading) * fleeWeight * 2
  const hz =
    Math.sin(r.heading + wander * hours) * 0.35 +
    Math.sin(toTarget) * (1 - fleeWeight) +
    Math.sin(fleeHeading) * fleeWeight * 2
  if (hx !== 0 || hz !== 0) r.heading = Math.atan2(hz, hx)

  const step = RODENT_METRES_PER_HOUR * RODENT_DUTY * hours
  r.pos = vec2(inArena(r.pos.x + Math.cos(r.heading) * step), inArena(r.pos.z + Math.sin(r.heading) * step))

  if (r.ageHours >= r.lifespanHours) r.alive = false
}

/** How much cat odour this rodent is standing in — the HUD's "exposure" readout. */
export const rodentExposure = (r: RodentAgent, odour: Float64Array): number => odourAt(odour, r.pos)
