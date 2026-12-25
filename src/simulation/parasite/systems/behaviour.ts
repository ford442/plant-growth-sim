/**
 * The behavioural layer: rodents, cats and the odour between them.
 *
 * This is the system that makes the felid passage **emerge**. Everything it
 * needs is pure and lives in `../behaviour/`; what happens here is the ordering,
 * the copying that keeps the step pure, and the one flag that tells `stepWorld`
 * a cat has eaten the host.
 *
 * Three rules it must keep:
 *
 *  1. **Off means off.** With `cfg.behaviour` false it returns before drawing a
 *     single random number, so every run recorded before this layer existed
 *     replays byte for byte.
 *  2. **One clock.** It settles on the lesion gear in quarter-hour steps
 *     (`BEHAVIOUR_STEP_HOURS`), never on real time.
 *  3. **Order is output.** Cats move and mark before rodents react, so the
 *     gradient a rodent reads includes this settle's marks. Moving either pass,
 *     or a draw inside one, moves the golden run.
 */

import { nextFloat, type Rng } from '../math'
import { PARASITE_SPECIES } from '../modifiers'
import { nextTransition } from '../lifeCycleGraph'
import { createBfdState } from '../bfdSwitch'
import { diffuseOdour, type Vec2 } from '../behaviour/arena'
import { DETECT_RADIUS } from '../behaviour/rodent'
import { stepFelid, type FelidAgent } from '../behaviour/felid'
import { cystLoadOf, fearLabel, type CystLoad } from '../behaviour/manipulation'
import { reducedLoad, stepRodent, type RodentAgent } from '../behaviour/rodent'
import {
  BEHAVIOUR_STEP_HOURS,
  INGEST_CHANCE_PER_OOCYST,
  MAX_SETTLES_PER_STEP,
  type BehaviourState,
} from '../behaviour/state'
import type { ParasiteConfig } from '../model'
import { logEvent, type Draft, type System } from './draft'

export const behaviour: System = (d, cfg, clocks, rng) => {
  const prev = d.world.behaviour
  // off, or a world that never had an arena: not one draw, not one allocation
  if (!cfg.behaviour || prev === null) return

  const owed = prev.settleHours + clocks.lesion
  if (owed < BEHAVIOUR_STEP_HOURS) {
    // nothing due: bank the time. The odour array is shared with the input world
    // on purpose — this branch writes none of it.
    d.behaviour = { ...prev, settleHours: owed, focalPredated: false }
    return
  }

  // Something is due, so copy what will be written. Shallow copies are enough:
  // `stepRodent` and `stepFelid` replace `pos` with a fresh vector and never
  // write `burrow` or `territory`.
  const next: BehaviourState = {
    ...prev,
    rodents: prev.rodents.map((r) => ({ ...r })),
    cats: prev.cats.map((c) => ({ ...c })),
    odour: prev.odour.slice(),
    focalPredated: false,
  }

  let hours = owed
  let settles = 0
  while (hours >= BEHAVIOUR_STEP_HOURS && settles < MAX_SETTLES_PER_STEP) {
    hours -= BEHAVIOUR_STEP_HOURS
    next.settles++
    settles++
    settle(d, cfg, next, rng)
  }
  // the excess is dropped rather than banked, exactly as `advanceClock` drops a
  // hitch: it cannot happen at the fixed step, and banking it would let one slow
  // frame owe the arena a day
  next.settleHours = hours < BEHAVIOUR_STEP_HOURS ? hours : 0
  d.behaviour = next
}

/** One quarter-hour of the arena. */
function settle(d: Draft, cfg: ParasiteConfig, b: BehaviourState, rng: Rng): void {
  const h = BEHAVIOUR_STEP_HOURS
  diffuseOdour(b.odour, h)

  // --- cats: patrol, mark, hunt ------------------------------------------
  for (const cat of b.cats) {
    const caught = stepFelid(cat, b.rodents, b.odour, h, b.settles, rng)
    if (caught) takePrey(d, cfg, b, cat, caught)
  }

  // --- rodents: steer by hunger, wander and the gradient -------------------
  const focalLoad = cystLoadOf(d.cysts)
  for (const r of b.rodents) {
    if (!r.alive) continue
    const load: CystLoad = r.id === b.focalId ? focalLoad : reducedLoad(r.infectedHours)
    stepRodent(r, b.odour, load, nearestCat(b.cats, r), h, b.settles)
    if (!r.alive) died(d, cfg, b, r)
  }

  // --- the environment's oocysts find new carriers -------------------------
  // Only in soil, and only while something viable is lying in it, so a run in a
  // host draws nothing here.
  if (d.world.compartment === 'environment') {
    const viable = d.oocysts.reduce((n, o) => n + (o.sporulated && o.viability > 0 ? 1 : 0), 0)
    if (viable > 0) {
      const p = Math.min(0.5, viable * INGEST_CHANCE_PER_OOCYST)
      for (const r of b.rodents) {
        if (!r.alive || r.infectedHours !== null || r.id === b.focalId) continue
        if (nextFloat(rng) < p) {
          r.infectedHours = 0
          b.reinfections++
          logEvent(d, 'passage', `A rodent swallowed oocysts from the soil — carrier ${b.reinfections} of a new generation.`)
        }
      }
    }
  }
}

/** The nearest cat this rodent can actually perceive, or null. Ties break on id. */
function nearestCat(cats: readonly FelidAgent[], r: RodentAgent): Vec2 | null {
  let best: FelidAgent | null = null
  let bestD = DETECT_RADIUS * DETECT_RADIUS
  for (const cat of cats) {
    const d = (cat.pos.x - r.pos.x) ** 2 + (cat.pos.z - r.pos.z) ** 2
    if (d < bestD) {
      best = cat
      bestD = d
    }
  }
  return best === null ? null : best.pos
}

/**
 * A cat caught a rodent. If it was the focal one, the `predation` transition
 * decides whether anything is actually transmitted, and `stepWorld` applies the
 * existing `enterFelidGut` to the committed world.
 */
function takePrey(d: Draft, cfg: ParasiteConfig, b: BehaviourState, cat: FelidAgent, prey: RodentAgent): void {
  prey.alive = false
  b.predations++
  if (prey.id !== b.focalId) {
    logEvent(d, 'passage', `Cat ${cat.id} took a rodent${prey.infectedHours === null ? '' : ' — an infected one'}.`)
    return
  }

  b.focalPredated = true
  if (b.firstPredationHour === null) b.firstPredationHour = d.lesionHours

  const oldest = d.cysts.reduce((m, c) => (c.intact ? Math.max(m, c.ageHours) : m), -1)
  carrierEnded(d, cfg, b, { predated: true, cystIntact: oldest >= 0, hoursInStage: oldest }, (id) =>
    id === 'predation'
      ? `A cat caught the host — ${fearLabel(prey.fearGain)}, and the cysts went with it.`
      : 'A cat caught the host before any cyst was infectious. Nothing was transmitted.',
  )
}

/** The focal rodent died of age: whatever it carried dies with it. */
function died(d: Draft, cfg: ParasiteConfig, b: BehaviourState, r: RodentAgent): void {
  b.deaths++
  if (r.id !== b.focalId) return
  const oldest = d.cysts.reduce((m, c) => (c.intact ? Math.max(m, c.ageHours) : m), -1)
  carrierEnded(
    d,
    cfg,
    b,
    { predated: false, cystIntact: oldest >= 0, hoursInStage: oldest },
    () => 'The host died of old age, unpredated. Cysts in a dead host reach no cat.',
  )
}

/**
 * The carrier's life ended. The life-cycle graph decides what that means, and
 * **only what it decides happens**.
 *
 * Three rules this has to keep, each of which it got wrong before:
 *
 *  1. *A missing transition is not a death.* Outside `intermediateTissue` both
 *     cyst transitions are closed, so `nextTransition` answers null — and in the
 *     environment compartment the draft shares its cyst objects with the input
 *     world (`createDraft`), so writing to them there would break `stepWorld`'s
 *     purity. Once the lineage has moved on to a felid gut or to soil, the
 *     arena rodent is no longer carrying it, and its death changes nothing.
 *  2. *A terminal death is a host death.* `focalDied` on its own is a flag only
 *     this layer reads; every existing objective asks about `host.health` and
 *     `parasiteExtinct`. Without this, a carrier that was eaten carrying nothing
 *     kept being simulated as a living infection.
 *  3. *Being eaten is not the same as transmitting.* `transmitted` is set only
 *     when the `predation` transition actually fires, so the HUD and the
 *     objectives can tell "a cat ate the carrier" from "the cysts reached a
 *     definitive host".
 */
function carrierEnded(
  d: Draft,
  cfg: ParasiteConfig,
  b: BehaviourState,
  ctx: { predated: boolean; cystIntact: boolean; hoursInStage: number },
  message: (id: 'predation' | 'rodentDeath') => string,
): void {
  const transition = nextTransition({
    stage: 'tissueCyst',
    compartment: d.world.compartment,
    hoursInStage: ctx.hoursInStage,
    bfd: createBfdState(),
    immunity: d.immunity,
    modifiers: d.mods,
    predated: ctx.predated,
    cystIntact: ctx.cystIntact,
    hostAlive: false,
  })
  if (transition === null) return // not in the host this lineage lives in: nothing to end

  // A cat is only a definitive host for a parasite that has a felid cycle.
  // `availablePassage` applies the same rule to the manual route; without it
  // here, a cat eating an *N. caninum* carrier would open a sexual cycle that
  // species does not have.
  const felidIsDefinitive = PARASITE_SPECIES[cfg.species].felidCycle
  if (transition.id === 'predation' && !felidIsDefinitive) {
    for (const c of d.cysts) c.intact = false
    b.focalDied = true
    d.host = { ...d.host, health: 0, collapsed: true }
    logEvent(
      d,
      'host',
      `A cat ate the carrier, but ${PARASITE_SPECIES[cfg.species].short} has no feline sexual cycle — a dead end.`,
    )
    return
  }

  if (transition.id === 'predation') {
    d.predation = true
    b.transmitted = true
    logEvent(d, 'passage', message('predation'))
    return
  }
  if (transition.id !== 'rodentDeath') return

  for (const c of d.cysts) c.intact = false
  b.focalDied = true
  // the carrier is dead, so the infection in it is over: say so where the rest
  // of the sim can see it, not only in a flag of this layer's own
  d.host = { ...d.host, health: 0, collapsed: true }
  logEvent(d, 'host', message('rodentDeath'))
}
