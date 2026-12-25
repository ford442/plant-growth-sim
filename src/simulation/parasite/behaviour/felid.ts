/**
 * Cats: the definitive host, as an agent on the arena rather than a button.
 *
 * A cat patrols a territory, marks it (which is what writes the odour field the
 * rodents read), and hunts whatever comes within reach. Catching the **focal**
 * rodent is the event the whole layer exists for: it is handed back to
 * `behaviourSystem`, which lets `stepWorld` apply the existing
 * `enterFelidGut`, so the sexual cycle that follows is code that has not changed.
 *
 * Parameters: `docs/research/toxoplasma-gondii-parameters.md` §11A.5. None of
 * them is a *T. gondii* measurement; they are the ecology the field view needs to
 * turn an aversion multiplier into a transmission event, and they are tagged as
 * such.
 */

import { nextFloat, nextRange, TAU, type Rng } from '../math'
import { ARENA_HALF, depositOdour, inArena, vec2, type Vec2 } from './arena'
import { hash01 } from './noise'
import { inBurrow, type RodentAgent } from './rodent'

/** Prowling speed, metres per second. MEASURED — a cat on patrol, order-of-magnitude. */
export const FELID_SPEED = 0.6

/** As with rodents, only part of an hour is spent moving. TUNING. */
export const FELID_DUTY = 0.02
export const FELID_METRES_PER_HOUR = FELID_SPEED * 3600 * FELID_DUTY

/** A rodent inside this radius is pursued, metres. TUNING. */
export const PURSUIT_RADIUS = 6

/** A rodent inside this radius can be caught, metres. TUNING. */
export const CAPTURE_RADIUS = 0.8

/**
 * Probability a contact becomes a kill against a rodent that is **not** avoiding
 * it. TUNING — domestic-cat success on small mammals is commonly put near a
 * third; this is that order, not a cited figure (§11A.5).
 */
export const CAPTURE_CHANCE = 0.35

/**
 * How much an intact aversion protects a rodent in contact: a vigilant animal
 * bolts, and a cat that has been noticed usually goes hungry. TUNING — the
 * literature reports that infection *raises* predation risk, not by how much.
 *
 * This is the hinge of the whole layer. The cysts do not make the cat faster;
 * they take away the rodent's reason to run. It is set high on purpose: a run
 * that ended because an alert carrier was unlucky would be a coin toss, not a
 * consequence, and the objective is meant to be lost by *playing* badly.
 */
export const VIGILANCE_ESCAPE = 0.99

/**
 * Chance this contact kills, given the rodent's aversion multiplier. 1 (intact)
 * gives `CAPTURE_CHANCE * (1 - VIGILANCE_ESCAPE)`; 0 or less gives the full
 * `CAPTURE_CHANCE`.
 */
export const captureChance = (fearGain: number): number =>
  CAPTURE_CHANCE * (1 - VIGILANCE_ESCAPE * Math.max(0, Math.min(1, fearGain)))

/** Speed multiplier while pursuing. TUNING — a cat closes faster than it patrols. */
export const PURSUIT_SPEED = 2.4

export interface FelidAgent {
  id: number
  pos: Vec2
  /** Centre of the patrolled territory. */
  territory: Vec2
  /** Territory radius, metres. */
  range: number
  /** Phase of the patrol circuit, radians. */
  circuit: number
  /** Id of the rodent being chased, or null while patrolling. */
  pursuingId: number | null
  kills: number
}

/**
 * A new cat. Draws four values from `rng`, in this order: territory x,
 * territory z, range, circuit phase.
 */
export function makeFelid(id: number, rng: Rng): FelidAgent {
  const territory = vec2(nextRange(rng, -ARENA_HALF, ARENA_HALF) * 0.6, nextRange(rng, -ARENA_HALF, ARENA_HALF) * 0.6)
  return {
    id,
    pos: { ...territory },
    territory,
    range: nextRange(rng, 0.25, 0.45) * ARENA_HALF,
    circuit: nextRange(rng, 0, TAU),
    pursuingId: null,
    kills: 0,
  }
}

/** Squared distance, so the hot loop takes no square root. */
const distance2 = (a: Vec2, b: Vec2): number => (a.x - b.x) ** 2 + (a.z - b.z) ** 2

/**
 * The live rodent this cat should be going after: the nearest one inside
 * `PURSUIT_RADIUS`, or null. Ties break on the lower id, so the choice does not
 * depend on the order the list happens to be in.
 */
export function pickQuarry(cat: FelidAgent, rodents: readonly RodentAgent[]): RodentAgent | null {
  let best: RodentAgent | null = null
  let bestD = PURSUIT_RADIUS * PURSUIT_RADIUS
  for (const r of rodents) {
    // underground, and so not on the menu
    if (!r.alive || inBurrow(r)) continue
    const d = distance2(cat.pos, r.pos)
    if (d < bestD || (d === bestD && best !== null && r.id < best.id)) {
      best = r
      bestD = d
    }
  }
  return best
}

/**
 * Move one cat by `hours`, in place, and mark its cell. Returns the rodent it
 * caught this step, or null.
 *
 * The capture roll is the one place the arena draws from the world's generator
 * rather than from counter noise: it is a genuine event, and keeping it in the
 * shared draw order is the convention the rest of the parasite sim follows.
 */
export function stepFelid(
  cat: FelidAgent,
  rodents: readonly RodentAgent[],
  odour: Float64Array,
  hours: number,
  settle: number,
  rng: Rng,
): RodentAgent | null {
  const quarry = pickQuarry(cat, rodents)
  cat.pursuingId = quarry?.id ?? null

  if (quarry) {
    const d = Math.sqrt(distance2(cat.pos, quarry.pos))
    const toward = Math.atan2(quarry.pos.z - cat.pos.z, quarry.pos.x - cat.pos.x)
    const step = Math.min(d, FELID_METRES_PER_HOUR * PURSUIT_SPEED * hours)
    cat.pos = vec2(inArena(cat.pos.x + Math.cos(toward) * step), inArena(cat.pos.z + Math.sin(toward) * step))
  } else {
    // patrol: a slow circuit of the territory, with its radius wobbled by noise
    cat.circuit += hours * 0.26 * (0.7 + 0.6 * hash01(cat.id, 0x7f4a, Math.floor(settle / 16)))
    const r = cat.range * (0.55 + 0.45 * hash01(cat.id, 0x1b87, Math.floor(settle / 16)))
    cat.pos = vec2(
      inArena(cat.territory.x + Math.cos(cat.circuit) * r),
      inArena(cat.territory.z + Math.sin(cat.circuit) * r),
    )
  }

  depositOdour(odour, cat.pos, hours)

  // a roll is made only for a rodent actually in reach, so an empty arena draws nothing
  if (quarry && distance2(cat.pos, quarry.pos) <= CAPTURE_RADIUS * CAPTURE_RADIUS) {
    if (nextFloat(rng) < captureChance(quarry.fearGain)) {
      cat.kills++
      return quarry
    }
  }
  return null
}
