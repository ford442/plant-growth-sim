import { describe, expect, it } from 'vitest'
import { type NicheId } from './hostImmunity'
import { lengthV } from './math'
import { DEFAULT_MODIFIERS, PARASITE_SPECIES, resolveModifiers } from './modifiers'
import {
  evaluateObjective,
  isReservoirCyst,
  LATENT_TARGET,
  objectiveBlocked,
  reservoirCysts,
  RESERVOIR_NICHES,
  RUNAWAY_TARGET,
  WINTER_TARGET_DAYS,
} from './objectives'
import { DEFAULT_TUNING } from './tuning'
import { advanceClocks } from './stages'
import {
  availablePassage,
  createWorld,
  DEFAULT_CONFIG,
  enterFelidGut,
  parasiteExtinct,
  seedEnvironment,
  shedToEnvironment,
  stepWorld,
  TISSUE_RADIUS,
  type Cyst,
  type ParasiteConfig,
  type ParasiteWorld,
} from './world'

const cfg = (over: Partial<ParasiteConfig> = {}): ParasiteConfig => ({
  ...DEFAULT_CONFIG,
  ...over,
  modifiers: { ...DEFAULT_MODIFIERS, ...(over.modifiers ?? {}) },
  effectors: { ...DEFAULT_CONFIG.effectors, ...(over.effectors ?? {}) },
  stress: { ...DEFAULT_CONFIG.stress, ...(over.stress ?? {}) },
})

/** Run the world forward by `hours` of lesion time in fixed small steps. */
function run(world: ReturnType<typeof createWorld>, config: ParasiteConfig, hours: number) {
  let w = world
  const clocks = advanceClocks(1 / 60, 0.5)
  const steps = Math.ceil(hours / clocks.lesion)
  for (let i = 0; i < steps; i++) w = stepWorld(w, config, clocks)
  return w
}

// ---------------------------------------------------------------------------
describe('world', () => {
  it('is deterministic for a given seed', () => {
    const c = cfg()
    const a = run(createWorld(c, 123), c, 200)
    const b = run(createWorld(c, 123), c, 200)
    expect(a.tally).toEqual(b.tally)
    expect(a.lesionHours).toBeCloseTo(b.lesionHours, 6)
    expect(a.host.health).toBeCloseTo(b.host.health, 10)
  })

  it('completes the lytic cycle: invade → PV → replicate → egress', () => {
    const c = cfg()
    const w = run(createWorld(c, 42), c, 400)
    expect(w.tally.lyticCycles).toBeGreaterThan(0)
    expect(w.host.cellsLysed).toBeGreaterThan(0)
    expect(w.log.some((e) => e.kind === 'invasion')).toBe(true)
    expect(w.log.some((e) => e.kind === 'egress')).toBe(true)
  })

  it('keeps every parasite inside the tissue volume', () => {
    const c = cfg()
    const w = run(createWorld(c, 8), c, 150)
    for (const a of w.agents) {
      expect(lengthV(a.glide.pos)).toBeLessThanOrEqual(TISSUE_RADIUS + 1e-6)
    }
  })

  it('reaches latency when the player pushes stress', () => {
    const c = cfg({ stress: { alkaline: 1, starvation: 0.6, heatShock: 0 } })
    const w = run(createWorld(c, 42), c, 900)
    expect(w.tally.conversions).toBeGreaterThan(0)
    expect(w.tally.cysts).toBeGreaterThan(0)
    expect(w.tally.bradyzoitesInCysts).toBeGreaterThan(1)
  })

  it('never forms a cyst in a ΔBFD1 run', () => {
    const c = cfg({ modifiers: { ...DEFAULT_MODIFIERS, deltaBfd1: true }, stress: { alkaline: 1, starvation: 1, heatShock: 1 } })
    const w = run(createWorld(c, 42), c, 900)
    expect(w.tally.cysts).toBe(0)
    expect(w.tally.conversions).toBe(0)
  })

  it('makes ΔMIC2 parasites fail to establish', () => {
    const wt = cfg()
    const ko = cfg({ modifiers: { ...DEFAULT_MODIFIERS, deltaMic2: true } })
    const a = run(createWorld(wt, 77), wt, 300)
    const b = run(createWorld(ko, 77), ko, 300)
    expect(b.tally.lyticCycles).toBeLessThan(a.tally.lyticCycles)
    expect(b.cells.filter((c) => c.pv).length).toBeLessThanOrEqual(a.cells.filter((c) => c.pv).length)
  })

  it('sporulates oocysts inside the documented 1–5 day window', () => {
    const cool = cfg({ temperature: 12, moisture: 0.95 })
    const early = run(seedEnvironment(createWorld(cool, 5), 20), cool, 20)
    expect(early.tally.sporulatedOocysts).toBe(0) // nothing before 1 day
    const later = run(seedEnvironment(createWorld(cool, 5), 20), cool, 130)
    expect(later.tally.sporulatedOocysts).toBeGreaterThan(0) // all within 5 days
    expect(later.log.some((e) => e.kind === 'sporulation')).toBe(true)
  })

  it('weathers oocysts away far faster when hot and dry', () => {
    const cool = cfg({ temperature: 12, moisture: 0.95 })
    const hot = cfg({ temperature: 44, moisture: 0.02 })
    const viable = (w: ReturnType<typeof createWorld>) =>
      w.oocysts.filter((o) => o.sporulated && o.viability > 0).length
    const a = run(seedEnvironment(createWorld(cool, 5), 20), cool, 130)
    const b = run(seedEnvironment(createWorld(hot, 5), 20), hot, 130)
    expect(viable(a)).toBeGreaterThan(viable(b))
    // given long enough, the hot dry cohort is simply gone
    expect(run(seedEnvironment(createWorld(hot, 5), 20), hot, 1500).oocysts.length).toBe(0)
  })

  it('lets an ideally stored oocyst outlast the endurance objective', () => {
    const ideal = cfg({ temperature: 15, moisture: 1 })
    const w = run(seedEnvironment(createWorld(ideal, 5), 12), ideal, 130)
    const shelfDays = Math.max(
      0,
      ...w.oocysts.filter((o) => o.sporulated && o.viability > 0).map((o) => o.shelfHours / 24),
    )
    expect(shelfDays).toBeGreaterThan(WINTER_TARGET_DAYS)
  })

  it('runs the felid passage through gametogony and back to soil', () => {
    const c = cfg({ stress: { alkaline: 1, starvation: 0.5, heatShock: 0 } })
    let w = run(createWorld(c, 42), c, 700)
    expect(w.cysts.filter((x) => x.intact).length).toBeGreaterThan(0)
    expect(availablePassage(w, c)?.id).toBe('felid')

    w = enterFelidGut(w, c)
    expect(w.compartment).toBe('felidGut')
    expect(w.agents.length).toBeGreaterThan(0)
    expect(w.agents.every((a) => a.stage === 'bradyzoite')).toBe(true)
    // nothing to shed until the sexual cycle has actually run
    expect(availablePassage(w, c)).toBeNull()

    w = run(w, c, 600)
    expect(w.oocystsReady).toBeGreaterThan(0)
    expect(availablePassage(w, c)?.id).toBe('shed')

    const ready = w.oocystsReady
    w = shedToEnvironment(w, 12)
    expect(w.compartment).toBe('environment')
    expect(w.oocysts.length).toBe(Math.min(12, ready))
    expect(w.oocystsReady).toBe(0)
    expect(w.tally.oocystsShed).toBeGreaterThan(0)
  })

  it('does not step while both clocks are zero', () => {
    const c = cfg()
    const w = createWorld(c, 1)
    expect(stepWorld(w, c, { action: 0, lesion: 0 })).toBe(w)
  })
})

// ---------------------------------------------------------------------------
describe('objectives', () => {
  /** A world holding `n` cysts of `diameter` µm in `niche`, at day `day`. */
  function withCysts(
    base: ParasiteWorld,
    n: number,
    opts: { diameter?: number; niche?: NicheId; day?: number; health?: number } = {},
  ): ParasiteWorld {
    const diameter = opts.diameter ?? DEFAULT_TUNING.matureDiameterUm
    const niche = opts.niche ?? 'cnsCortex'
    const cysts: Cyst[] = Array.from({ length: n }, (_, i) => ({
      id: 1000 + i,
      niche,
      pos: { x: 0, y: 0, z: 0 },
      diameter,
      wall: 0.4,
      bradyzoites: 512,
      ageHours: 500,
      bfd: { bfd1: 1, bfd2: 1, locked: true, everLocked: true, committedHours: 400 },
      divisionTimer: 0,
      intact: true,
    }))
    return {
      ...base,
      lesionHours: (opts.day ?? 0) * 24,
      host: { ...base.host, health: opts.health ?? 0.8 },
      cysts,
      tally: { ...base.tally, cysts: n, matureCysts: n },
    }
  }

  it('starts active and reports progress toward the latency target', () => {
    const c = cfg()
    const w = createWorld(c, 1)
    const p = evaluateObjective('latentPassage', w, c)
    expect(p.status).toBe('active')
    expect(p.progress).toBe(0)
    expect(p.metric).toContain(String(LATENT_TARGET))
  })

  it('loses the latency objective when the host dies', () => {
    const c = cfg()
    const w = createWorld(c, 1)
    const dead = { ...w, host: { ...w.host, health: 0 } }
    const p = evaluateObjective('latentPassage', dead, c)
    expect(p.status).toBe('lost')
    expect(p.reason).toMatch(/died/i)
  })

  it('loses the latency objective when the host is merely dying, not yet dead', () => {
    const c = cfg()
    const w = createWorld(c, 1)
    const sick = { ...w, host: { ...w.host, health: c.tuning.hostFloor } }
    const p = evaluateObjective('latentPassage', sick, c)
    expect(p.status).toBe('lost')
    expect(p.reason).toMatch(/floor/i)
  })

  it('only counts intact, well-grown cysts in CNS or muscle as reservoir', () => {
    const tuning = DEFAULT_TUNING
    const base: Cyst = {
      id: 1,
      niche: 'cnsCortex',
      pos: { x: 0, y: 0, z: 0 },
      diameter: tuning.matureDiameterUm,
      wall: 0.4,
      bradyzoites: 512,
      ageHours: 1,
      bfd: { bfd1: 1, bfd2: 1, locked: true, everLocked: true, committedHours: 1 },
      divisionTimer: 0,
      intact: true,
    }
    expect(isReservoirCyst(base, tuning)).toBe(true)
    // one short of the diameter, ruptured, or in the retina: none of them count
    expect(isReservoirCyst({ ...base, diameter: tuning.matureDiameterUm - 0.1 }, tuning)).toBe(false)
    expect(isReservoirCyst({ ...base, intact: false }, tuning)).toBe(false)
    expect(isReservoirCyst({ ...base, niche: 'retina' }, tuning)).toBe(false)
    for (const niche of RESERVOIR_NICHES) {
      expect(isReservoirCyst({ ...base, niche }, tuning)).toBe(true)
    }
  })

  it('does not win before the window closes, however many cysts are banked', () => {
    const c = cfg()
    const w = withCysts(createWorld(c, 1), c.tuning.latentTarget * 2, { day: c.tuning.holdDays - 1 })
    const p = evaluateObjective('latentPassage', w, c)
    expect(reservoirCysts(w, c.tuning)).toBeGreaterThan(c.tuning.latentTarget)
    expect(p.status).toBe('active')
    // the cyst half of the bar is full, the time half is not
    expect(p.progress).toBeGreaterThan(0.9)
    expect(p.progress).toBeLessThan(1)
  })

  it('wins at the deadline on enough reservoir cysts with a live host', () => {
    const c = cfg()
    const w = withCysts(createWorld(c, 1), c.tuning.latentTarget, { day: c.tuning.holdDays })
    const p = evaluateObjective('latentPassage', w, c)
    expect(p.status).toBe('won')
    expect(p.progress).toBe(1)
    expect(p.reason).toMatch(/latency established/i)
  })

  it('loses at the deadline when the reservoir is one cyst short', () => {
    const c = cfg()
    const w = withCysts(createWorld(c, 1), c.tuning.latentTarget - 1, { day: c.tuning.holdDays })
    const p = evaluateObjective('latentPassage', w, c)
    expect(p.status).toBe('lost')
    expect(p.reason).toMatch(/window/i)
  })

  it('does not count retinal cysts toward the win, and says so', () => {
    const c = cfg()
    const w = withCysts(createWorld(c, 1), c.tuning.latentTarget, { day: c.tuning.holdDays, niche: 'retina' })
    const p = evaluateObjective('latentPassage', w, c)
    expect(p.status).toBe('lost')
    expect(p.detail.join(' ')).toMatch(/retinal/i)
  })

  it('loses the latency objective the moment the host clears the lineage', () => {
    const c = cfg()
    const w = createWorld(c, 1)
    const cleared: ParasiteWorld = {
      ...w,
      lesionHours: 24 * 5,
      agents: [],
      overflow: 0,
      cells: w.cells.map((cell) => ({ ...cell, pv: null })),
      cysts: [],
      oocysts: [],
      oocystsReady: 0,
    }
    expect(parasiteExtinct(cleared)).toBe(true)
    const p = evaluateObjective('latentPassage', cleared, c)
    expect(p.status).toBe('lost')
    expect(p.reason).toMatch(/cleared/i)
  })

  it('does not call a lineage extinct while a cyst or a fraction of the pool survives', () => {
    const c = cfg()
    const w = createWorld(c, 1)
    const bare: ParasiteWorld = {
      ...w,
      agents: [],
      overflow: 0,
      cells: w.cells.map((cell) => ({ ...cell, pv: null })),
      cysts: [],
      oocysts: [],
      oocystsReady: 0,
    }
    // one intact cyst *is* latency, which is what the objective wants
    expect(parasiteExtinct(withCysts(bare, 1))).toBe(false)
    // a whole parasite still in the aggregate pool counts; a fraction does not
    expect(parasiteExtinct({ ...bare, overflow: 1 })).toBe(false)
    expect(parasiteExtinct({ ...bare, overflow: 0.4 })).toBe(true)
  })

  it('reads its thresholds from the config, so the debug panel can retune a live run', () => {
    const w = withCysts(createWorld(cfg(), 1), 3, { day: 10 })
    const strict = cfg({ tuning: { ...DEFAULT_TUNING, latentTarget: 8, holdDays: 30 } })
    const lenient = cfg({ tuning: { ...DEFAULT_TUNING, latentTarget: 3, holdDays: 10 } })
    expect(evaluateObjective('latentPassage', w, strict).status).toBe('active')
    expect(evaluateObjective('latentPassage', w, lenient).status).toBe('won')
  })

  it('wins the runaway objective on lytic cycles, loses it on host death', () => {
    const c = cfg({ modifiers: { ...DEFAULT_MODIFIERS, deltaBfd1: true } })
    const w = createWorld(c, 1)
    const won = { ...w, tally: { ...w.tally, lyticCycles: RUNAWAY_TARGET } }
    expect(evaluateObjective('runaway', won, c).status).toBe('won')
    const lost = { ...w, host: { ...w.host, health: 0 } }
    expect(evaluateObjective('runaway', lost, c).status).toBe('lost')
  })

  it('flags objectives that a modifier makes impossible', () => {
    expect(objectiveBlocked('latentPassage', { ...DEFAULT_MODIFIERS, deltaBfd1: true })).toBeTruthy()
    expect(objectiveBlocked('runaway', { ...DEFAULT_MODIFIERS, deltaBfd1: true })).toBeNull()
    expect(objectiveBlocked('latentPassage', DEFAULT_MODIFIERS)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
describe('comparative species', () => {
  it('forces terminal latency for H. hammondi', () => {
    const mods = resolveModifiers('hhammondi', DEFAULT_MODIFIERS)
    expect(mods.lockedLatency).toBe(true)
    expect(PARASITE_SPECIES.hhammondi.felidCycle).toBe(true)
  })

  it('has no feline sexual cycle for N. caninum or B. besnoiti', () => {
    expect(PARASITE_SPECIES.ncaninum.felidCycle).toBe(false)
    expect(PARASITE_SPECIES.bbesnoiti.felidCycle).toBe(false)
  })
})
