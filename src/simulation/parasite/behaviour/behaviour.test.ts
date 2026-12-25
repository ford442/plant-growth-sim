/**
 * The behavioural layer: that it is pure, that it is deterministic, that the
 * dose response can only ever go one way, and — the point of the whole thing —
 * that a seeded run reaches the felid stage with no player passage at all.
 *
 * The companion assertion lives in `golden.test.ts`: with the layer **off**,
 * every run recorded before it existed is byte-identical.
 */

import { describe, expect, it } from 'vitest'
import { deepFreeze, expectNotMutated } from '../../../testing/deepFreeze'
import { FIXED_STEP_CLOCKS } from '../fixedStep'
import { DEFAULT_MODIFIERS } from '../modifiers'
import { evaluateObjective } from '../objectives'
import { createWorld, DEFAULT_CONFIG, seedEnvironment, stepWorld, type ParasiteConfig, type ParasiteWorld } from '../world'
import { ODOUR_CELLS, odourTotal } from './arena'
import { captureChance, CAPTURE_CHANCE, VIGILANCE_ESCAPE } from './felid'
import {
  AMYGDALA_WEIGHT,
  ATTRACTION_FLOOR,
  BEHAVIOUR_MIN_BRADYZOITES,
  cystLoadOf,
  fearResponse,
  ratchetFear,
  weightedCnsLoad,
  type CystLoad,
} from './manipulation'
import { BEHAVIOUR_STEP_HOURS, createBehaviour, focalRodent } from './state'
import { createRng } from '../math'

const cfg = (over: Partial<ParasiteConfig> = {}): ParasiteConfig => ({
  ...DEFAULT_CONFIG,
  behaviour: true,
  ...over,
  modifiers: { ...DEFAULT_MODIFIERS, ...(over.modifiers ?? {}) },
  effectors: { ...DEFAULT_CONFIG.effectors, ...(over.effectors ?? {}) },
  stress: { ...DEFAULT_CONFIG.stress, ...(over.stress ?? {}) },
})

/** The stress a player pushes to open BFD1 — cysts are the input to everything here. */
const STRESSED = cfg({ stress: { alkaline: 0.8, starvation: 0.3, heatShock: 0 } })

function run(world: ParasiteWorld, config: ParasiteConfig, hours: number): ParasiteWorld {
  let w = world
  const steps = Math.round(hours / FIXED_STEP_CLOCKS.lesion)
  for (let i = 0; i < steps; i++) w = stepWorld(w, config, FIXED_STEP_CLOCKS)
  return w
}

// ---------------------------------------------------------------------------
// The dose response
// ---------------------------------------------------------------------------

describe('fearResponse', () => {
  it('leaves an uninfected rodent with its aversion fully intact', () => {
    expect(fearResponse({ amygdala: 0, otherCns: 0 })).toBe(1)
  })

  it('never answers more aversion for more cysts: monotone in both components', () => {
    // the property the issue asks for, over the whole grid rather than a sample
    for (let other = 0; other <= 12; other++) {
      let previous = Infinity
      for (let amygdala = 0; amygdala <= 12; amygdala++) {
        const now = fearResponse({ amygdala, otherCns: other })
        expect(now).toBeLessThanOrEqual(previous)
        previous = now
      }
    }
    for (let amygdala = 0; amygdala <= 12; amygdala++) {
      let previous = Infinity
      for (let other = 0; other <= 12; other++) {
        const now = fearResponse({ amygdala, otherCns: other })
        expect(now).toBeLessThanOrEqual(previous)
        previous = now
      }
    }
  })

  it('weights an amygdala cyst above one elsewhere in the CNS, by the measured ratio', () => {
    // Vyas 2007: ~0.16 vs ~0.10 cysts/mm³ (research §11A.3)
    expect(AMYGDALA_WEIGHT).toBeCloseTo(1.6, 5)
    expect(weightedCnsLoad({ amygdala: 1, otherCns: 0 })).toBeCloseTo(AMYGDALA_WEIGHT, 10)
    expect(fearResponse({ amygdala: 1, otherCns: 0 })).toBeLessThan(fearResponse({ amygdala: 0, otherCns: 1 }))
  })

  it('saturates toward attraction rather than running away to minus infinity', () => {
    const huge = fearResponse({ amygdala: 1e6, otherCns: 1e6 })
    expect(huge).toBeGreaterThanOrEqual(-ATTRACTION_FLOOR - 1e-9)
    expect(huge).toBeLessThan(0)
    // a burden that big is well past "aversion lost"
    expect(fearResponse({ amygdala: 4, otherCns: 4 })).toBeLessThan(0)
  })

  it('treats a negative or nonsense load as no load at all', () => {
    expect(fearResponse({ amygdala: -5, otherCns: -5 })).toBe(1)
  })

  it('ratchets: aversion lost does not come back when the cysts are cleared', () => {
    // Ingram 2013 (contested, §11A.2) — the whole reason this is a ratchet
    const loaded: CystLoad = { amygdala: 3, otherCns: 3 }
    const fallen = ratchetFear(1, loaded)
    expect(fallen).toBeLessThan(0.2)
    expect(ratchetFear(fallen, { amygdala: 0, otherCns: 0 })).toBe(fallen)
  })
})

describe('cystLoadOf', () => {
  const cyst = (over: Partial<Parameters<typeof cystLoadOf>[0][number]>) => ({
    id: 1,
    niche: 'cnsCortex' as const,
    pos: { x: 0, y: 0, z: 0 },
    diameter: 40,
    wall: 0.4,
    bradyzoites: BEHAVIOUR_MIN_BRADYZOITES,
    ageHours: 500,
    bfd: { bfd1: 1, bfd2: 1, locked: true, everLocked: true, committedHours: 100 },
    divisionTimer: 0,
    intact: true,
    ...over,
  })

  it('counts only intact CNS cysts that are chronic', () => {
    expect(cystLoadOf([cyst({})])).toEqual({ amygdala: 0, otherCns: 1 })
    expect(cystLoadOf([cyst({ niche: 'cnsAmygdala' })])).toEqual({ amygdala: 1, otherCns: 0 })
    // a cyst in muscle or retina is a reservoir, but it is not in the brain
    for (const niche of ['skeletalMuscle', 'cardiacMuscle', 'retina'] as const) {
      expect(cystLoadOf([cyst({ niche })])).toEqual({ amygdala: 0, otherCns: 0 })
    }
    expect(cystLoadOf([cyst({ intact: false })])).toEqual({ amygdala: 0, otherCns: 0 })
    expect(cystLoadOf([cyst({ bradyzoites: BEHAVIOUR_MIN_BRADYZOITES - 1 })])).toEqual({ amygdala: 0, otherCns: 0 })
  })
})

describe('captureChance', () => {
  it('protects a vigilant rodent and spares an indifferent one nothing', () => {
    expect(captureChance(1)).toBeCloseTo(CAPTURE_CHANCE * (1 - VIGILANCE_ESCAPE), 10)
    expect(captureChance(0)).toBeCloseTo(CAPTURE_CHANCE, 10)
    // an attracted rodent is no easier to catch than an indifferent one: the
    // parasite removes the escape, it does not make the cat faster
    expect(captureChance(-1)).toBeCloseTo(CAPTURE_CHANCE, 10)
    expect(captureChance(1)).toBeLessThan(captureChance(0.5))
    expect(captureChance(0.5)).toBeLessThan(captureChance(0))
  })
})

// ---------------------------------------------------------------------------
// Purity and determinism
// ---------------------------------------------------------------------------

describe('purity: the arena', () => {
  // mid-run, so there are cysts, a marked field and rodents that have moved
  const scenarios: Array<[string, () => ParasiteWorld]> = [
    ['a fresh arena', () => createWorld(STRESSED, 42)],
    ['an arena a few days in', () => run(createWorld(STRESSED, 42), STRESSED, 96)],
    [
      // The compartment that caught a real bug. In soil the draft does not copy
      // the cyst list — there is nothing in the environment that changes cysts —
      // so anything the arena writes to a cyst there lands in the *input* world.
      // The carrier's death must therefore do nothing at all outside the host
      // the lineage is actually in.
      'an arena whose lineage has moved to the soil, carrying old cysts',
      () => {
        const latent = run(createWorld(STRESSED, 42), STRESSED, 400)
        expect(latent.cysts.some((c) => c.intact)).toBe(true)
        return run(seedEnvironment(latent, 12), STRESSED, 24)
      },
    ],
  ]

  for (const [name, make] of scenarios) {
    it(`does not mutate its input: ${name}`, () => {
      const world = make()
      expect(world.behaviour).not.toBeNull()
      // `Object.freeze` throws on a typed array with elements, so the odour
      // field is frozen as a recorded copy and compared afterwards
      expect(() => stepWorld(deepFreeze(world), STRESSED, FIXED_STEP_CLOCKS)).not.toThrow()
      expectNotMutated(world)
    })

    it(`answers the same thing every time: ${name}`, () => {
      const world = make()
      const a = stepWorld(world, STRESSED, FIXED_STEP_CLOCKS)
      const b = stepWorld(world, STRESSED, FIXED_STEP_CLOCKS)
      expect(b).toEqual(a)
    })

    it(`never hands back the odour field it was given: ${name}`, () => {
      const world = make()
      let w = world
      // step until a settle actually runs, which is when the field is written
      for (let i = 0; i <= Math.ceil(BEHAVIOUR_STEP_HOURS / FIXED_STEP_CLOCKS.lesion); i++) {
        w = stepWorld(w, STRESSED, FIXED_STEP_CLOCKS)
      }
      expect(w.behaviour!.odour).not.toBe(world.behaviour!.odour)
    })
  }
})

describe('determinism', () => {
  it('replays identically from the same seed', () => {
    const a = run(createWorld(STRESSED, 42), STRESSED, 72)
    const b = run(createWorld(STRESSED, 42), STRESSED, 72)
    expect(b.behaviour).toEqual(a.behaviour)
    expect(b.rng.seed).toBe(a.rng.seed)
  })

  it('plays a different arena from a different seed', () => {
    const a = run(createWorld(STRESSED, 42), STRESSED, 72)
    const b = run(createWorld(STRESSED, 43), STRESSED, 72)
    expect(b.behaviour!.rodents[0].burrow).not.toEqual(a.behaviour!.rodents[0].burrow)
  })

  it('does not depend on how the lesion hours were delivered in whole settles', () => {
    // two fixed steps of the same total, against one of double length: both owe
    // the same number of settles, so the arena must agree
    const one = { action: FIXED_STEP_CLOCKS.action * 2, lesion: BEHAVIOUR_STEP_HOURS }
    const half = { action: FIXED_STEP_CLOCKS.action, lesion: BEHAVIOUR_STEP_HOURS / 2 }
    const world = createWorld(STRESSED, 7)
    const a = stepWorld(world, STRESSED, one)
    const b = stepWorld(stepWorld(world, STRESSED, half), STRESSED, half)
    expect(b.behaviour!.settles).toBe(a.behaviour!.settles)
    expect(b.behaviour!.rodents.map((r) => r.pos)).toEqual(a.behaviour!.rodents.map((r) => r.pos))
  })
})

// ---------------------------------------------------------------------------
// The arena itself
// ---------------------------------------------------------------------------

describe('the arena', () => {
  it('starts with the cats’ territories already marked', () => {
    const b = createBehaviour(createRng(42), 1)
    expect(b.odour.length).toBe(ODOUR_CELLS * ODOUR_CELLS)
    expect(odourTotal(b.odour)).toBeGreaterThan(0)
    expect(b.focalId).toBe(b.rodents[0].id)
    expect(b.rodents.every((r) => r.alive && r.fearGain === 1)).toBe(true)
  })

  it('banks time without touching anything until a settle is due', () => {
    const world = createWorld(STRESSED, 42)
    const next = stepWorld(world, STRESSED, FIXED_STEP_CLOCKS)
    expect(next.behaviour!.settles).toBe(0)
    expect(next.behaviour!.settleHours).toBeCloseTo(FIXED_STEP_CLOCKS.lesion, 10)
    // a quiet step does no work at all: the field is the very same array
    expect(next.behaviour!.odour).toBe(world.behaviour!.odour)
    expect(next.behaviour!.rodents[0].pos).toEqual(world.behaviour!.rodents[0].pos)
  })

  it('keeps every rodent inside the arena', () => {
    const w = run(createWorld(STRESSED, 42), STRESSED, 240)
    for (const r of w.behaviour!.rodents) {
      expect(Math.abs(r.pos.x)).toBeLessThanOrEqual(20)
      expect(Math.abs(r.pos.z)).toBeLessThanOrEqual(20)
    }
    for (const c of w.behaviour!.cats) {
      expect(Math.abs(c.pos.x)).toBeLessThanOrEqual(20)
      expect(Math.abs(c.pos.z)).toBeLessThanOrEqual(20)
    }
  })

  it('leaves the odour field finite and non-negative however long it runs', () => {
    const w = run(createWorld(STRESSED, 42), STRESSED, 480)
    const field = w.behaviour!.odour
    for (let i = 0; i < field.length; i++) {
      expect(Number.isFinite(field[i])).toBe(true)
      expect(field[i]).toBeGreaterThanOrEqual(0)
    }
  })
})

// ---------------------------------------------------------------------------
// The thing the layer exists for
// ---------------------------------------------------------------------------

describe('the felid passage, with nobody pressing a button', () => {
  /** Run until the carrier is eaten (or the window closes), with no passage call. */
  function untilEaten(seed: number, maxDays = 120) {
    let w = createWorld(STRESSED, seed)
    const steps = Math.round((maxDays * 24) / FIXED_STEP_CLOCKS.lesion)
    let fearAtDeath: number | null = null
    for (let i = 0; i < steps; i++) {
      const focal = focalRodent(w.behaviour!)
      w = stepWorld(w, STRESSED, FIXED_STEP_CLOCKS)
      if (w.behaviour!.focalPredated) fearAtDeath = focal?.fearGain ?? null
      if (w.compartment === 'felidGut') break
    }
    return { world: w, fearAtDeath }
  }

  it('gets the carrier eaten and lands in the felid gut, from seed 42', () => {
    const { world, fearAtDeath } = untilEaten(42)
    expect(world.compartment).toBe('felidGut')
    expect(world.behaviour!.firstPredationHour).not.toBeNull()
    // and it happened because the aversion had gone, not by bad luck
    expect(fearAtDeath).not.toBeNull()
    expect(fearAtDeath!).toBeLessThan(1)
    // the bradyzoites really did get into enterocyte-stage agents
    expect(world.agents.length).toBeGreaterThan(0)
    expect(world.agents.every((a) => a.stage === 'bradyzoite')).toBe(true)
  })

  it('pins the hour of first predation (seed 42)', () => {
    // A golden. If this moves, the arena plays differently: decide whether that
    // was intended, re-record, and say why in the commit.
    const { world } = untilEaten(42)
    expect(Math.round(world.behaviour!.firstPredationHour!)).toMatchInlineSnapshot(`222`)
  })

  it('keeps the carrier alive while its cysts are too young to transmit', () => {
    // The phenotype must not arrive before there is anything worth transmitting:
    // an early death is a loss, and `BEHAVIOUR_MIN_BRADYZOITES` is what prevents it.
    let w = createWorld(STRESSED, 42)
    for (let i = 0; i < Math.round((24 * 5) / FIXED_STEP_CLOCKS.lesion); i++) {
      w = stepWorld(w, STRESSED, FIXED_STEP_CLOCKS)
    }
    expect(focalRodent(w.behaviour!)?.alive).toBe(true)
    expect(focalRodent(w.behaviour!)?.fearGain).toBe(1)
  })

  it('wins "Fatal attraction" on the step the passage lands', () => {
    const { world } = untilEaten(42)
    const progress = evaluateObjective('fatalAttraction', world, STRESSED)
    expect(progress.status).toBe('won')
    expect(progress.reason).toMatch(/felid gut/i)
  })

  it('leaves the world alone when the carrier is taken outside the host it lives in', () => {
    // Being eaten only means something while the lineage is in that rodent. Once
    // it has moved to a felid gut or to soil, a cat taking the arena rodent is
    // ecology, not a transition: the cysts it left behind must not be touched.
    const latent = run(createWorld(STRESSED, 42), STRESSED, 400)
    const soil = seedEnvironment(latent, 12)
    const intactBefore = soil.cysts.filter((c) => c.intact).length
    const endedBefore = { died: soil.behaviour!.focalDied, transmitted: soil.behaviour!.transmitted }
    expect(intactBefore).toBeGreaterThan(0)

    // long enough that cats certainly take rodents in the arena
    const later = run(soil, STRESSED, 240)
    expect(later.behaviour!.predations).toBeGreaterThan(soil.behaviour!.predations)
    // nothing a cat does in the arena now touches the cysts or the lineage's state
    expect(later.cysts.filter((c) => c.intact).length).toBe(intactBefore)
    expect(later.behaviour!.focalDied).toBe(endedBefore.died)
    expect(later.behaviour!.transmitted).toBe(endedBefore.transmitted)
    // and the world it was stepped from is untouched — in soil the draft shares
    // these very cyst objects, so a write would land here
    expect(soil.cysts.filter((c) => c.intact).length).toBe(intactBefore)
  })

  it('does not call a cat a definitive host for a species that has no felid cycle', () => {
    // N. caninum's definitive host is a canid. A cat eating its carrier is a
    // dead end, not a passage — the same rule `availablePassage` applies to the
    // manual route.
    const neospora = cfg({ species: 'ncaninum', stress: { alkaline: 0.8, starvation: 0.3, heatShock: 0 } })
    let w = createWorld(neospora, 42)
    const steps = Math.round((120 * 24) / FIXED_STEP_CLOCKS.lesion)
    for (let i = 0; i < steps; i++) {
      w = stepWorld(w, neospora, FIXED_STEP_CLOCKS)
      if (w.behaviour!.firstPredationHour !== null) break
    }
    expect(w.behaviour!.firstPredationHour).not.toBeNull()
    expect(w.compartment).toBe('intermediateTissue')
    expect(w.behaviour!.transmitted).toBe(false)
    expect(w.behaviour!.focalDied).toBe(true)
  })

  it('cannot be won at all with the layer off', () => {
    const off = cfg({ behaviour: false })
    const w = run(createWorld(off, 42), off, 72)
    expect(w.behaviour).toBeNull()
    const progress = evaluateObjective('fatalAttraction', w, off)
    expect(progress.status).toBe('active')
    expect(progress.metric).toMatch(/off/)
  })
})
