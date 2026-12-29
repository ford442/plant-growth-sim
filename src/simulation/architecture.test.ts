import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MAX_SEGMENTS,
  DEFAULT_PIPE_EXPONENT,
  DEFAULT_PLANT_SEED,
  SPECIES_LSYSTEMS,
  architectureCap,
  architectureStats,
  buildArchitecture,
  generateLSystem,
  interpretLSystem,
  leafNoise,
  leafSpec,
  type LSystemDef,
  type RuleSpecies,
} from './LSystem'
import { MAX_ITERATIONS, createMorphBuilder, stageOf } from './LSystemMorph'
import { createPlot, slotSeed, stepIndividual } from './plot'

const SPECIES = Object.keys(SPECIES_LSYSTEMS) as RuleSpecies[]

/** FNV-1a over the float32 bytes of the first and last segment endpoints. */
function checksum(species: RuleSpecies, n: number): string {
  const { segments } = interpretLSystem(generateLSystem(SPECIES_LSYSTEMS[species].axiom, SPECIES_LSYSTEMS[species].rules, n), SPECIES_LSYSTEMS[species])
  const a = segments[0]
  const b = segments[segments.length - 1]
  const f = new Float32Array([...a.start, ...a.end, ...b.start, ...b.end])
  let h = 0x811c9dc5
  for (const byte of new Uint8Array(f.buffer)) h = Math.imul(h ^ byte, 0x01000193)
  return (h >>> 0).toString(16)
}

describe('architecture budget', () => {
  it('keeps every species within its segment budget at the oldest age', () => {
    for (const s of SPECIES) {
      const stats = architectureStats(SPECIES_LSYSTEMS[s], MAX_ITERATIONS, MAX_ITERATIONS)
      expect(stats.segments, s).toBeLessThanOrEqual(8000)
    }
  })

  it('pins the capped iteration and counts per species', () => {
    const table = Object.fromEntries(
      SPECIES.map((s) => [s, architectureStats(SPECIES_LSYSTEMS[s], MAX_ITERATIONS, MAX_ITERATIONS)]),
    )
    expect(table).toMatchSnapshot()
  })

  it('counts match the real interpreter', () => {
    for (const s of SPECIES) {
      const def = SPECIES_LSYSTEMS[s]
      const n = architectureCap(def, MAX_ITERATIONS)
      const str = generateLSystem(def.axiom, def.rules, n)
      const { segments, leaves } = interpretLSystem(str, def)
      const stats = architectureStats(def, n, MAX_ITERATIONS)
      expect(stats.symbols, s).toBe(str.length)
      expect(stats.segments, s).toBe(segments.length)
      expect(stats.leaves, s).toBe(leaves.length)
      expect(stats.simplified).toBe(false)
    }
  })

  it('flags bamboo, rose and fern as simplified past their cap', () => {
    for (const s of ['bamboo', 'rose', 'fern'] as const) {
      expect(architectureStats(SPECIES_LSYSTEMS[s], MAX_ITERATIONS, MAX_ITERATIONS).simplified, s).toBe(true)
    }
  })

  it('stops the morph at the cap', () => {
    const def = SPECIES_LSYSTEMS.bamboo
    const cap = architectureCap(def, MAX_ITERATIONS)
    const m = createMorphBuilder(def).morph(MAX_ITERATIONS)
    expect(m.iterations).toBe(cap)
  })
})

describe('architecture IR is deterministic', () => {
  it('pins segment counts and endpoint checksums at iteration 2 and the cap', () => {
    const table = Object.fromEntries(
      SPECIES.flatMap((s) => {
        const cap = architectureCap(SPECIES_LSYSTEMS[s], MAX_ITERATIONS)
        return [2, cap].map((n) => {
          const def = SPECIES_LSYSTEMS[s]
          const count = interpretLSystem(generateLSystem(def.axiom, def.rules, n), def).segments.length
          return [`${s}@${n}`, { segments: count, checksum: checksum(s, n) }]
        })
      }),
    )
    expect(table).toMatchSnapshot()
  })

  it('a second interpretation matches byte for byte', () => {
    for (const s of SPECIES) {
      const def = SPECIES_LSYSTEMS[s]
      const str = generateLSystem(def.axiom, def.rules, architectureCap(def, MAX_ITERATIONS))
      expect(interpretLSystem(str, def), s).toEqual(interpretLSystem(str, def))
    }
  })
})

// ---------------------------------------------------------------------------
// The architecture value: seeded, identified, budgeted
// ---------------------------------------------------------------------------

const SEEDS = createPlot().map((p) => p.seed)
const leafSizes = (def: LSystemDef, n: number, seed: number) =>
  buildArchitecture(def, n, MAX_ITERATIONS, seed).leaves.map((l) => l.size)

describe('architecture value is reproducible per seed', () => {
  it('rose at iteration 5 is identical across two calls', () => {
    for (const seed of [DEFAULT_PLANT_SEED, ...SEEDS]) {
      const a = buildArchitecture(SPECIES_LSYSTEMS.rose, 5, MAX_ITERATIONS, seed)
      const b = buildArchitecture(SPECIES_LSYSTEMS.rose, 5, MAX_ITERATIONS, seed)
      expect(b).toEqual(a)
      expect(a.iterationsApplied).toBe(5)
      expect(a.iterationsRequested).toBe(5)
      expect(a.seed).toBe(seed)
      expect(a.simplified).toBe(false)
    }
  })

  it('draws every leaf from the seed, never from Math.random', () => {
    const random = vi.spyOn(Math, 'random')
    try {
      for (const s of SPECIES) {
        buildArchitecture(SPECIES_LSYSTEMS[s], MAX_ITERATIONS, MAX_ITERATIONS, SEEDS[0])
        const builder = createMorphBuilder(SPECIES_LSYSTEMS[s], SEEDS[0])
        for (let n = 0; n <= architectureCap(SPECIES_LSYSTEMS[s], MAX_ITERATIONS); n++) builder.morph(n)
      }
      expect(random).not.toHaveBeenCalled()
    } finally {
      random.mockRestore()
    }
  })

  it('gives another seed another plant: same branches, its own leaf sizes', () => {
    const def = SPECIES_LSYSTEMS.oak
    const a = buildArchitecture(def, 5, MAX_ITERATIONS, SEEDS[1])
    const b = buildArchitecture(def, 5, MAX_ITERATIONS, SEEDS[2])
    expect(b.segments).toEqual(a.segments) // the seed does not touch the branching
    expect(b.leaves.map((l) => l.position)).toEqual(a.leaves.map((l) => l.position))
    expect(b.leaves.map((l) => l.size)).not.toEqual(a.leaves.map((l) => l.size))
  })

  it('gives every slot of the bed its own leaves, and a reset the same ones back', () => {
    const def = SPECIES_LSYSTEMS.oak
    const sizes = SEEDS.map((seed) => leafSizes(def, 4, seed).join())
    expect(new Set(sizes).size).toBe(SEEDS.length)
    expect(createPlot().map((p) => leafSizes(def, 4, p.seed).join())).toEqual(sizes)
    expect(SEEDS).toEqual(SEEDS.map((_, i) => slotSeed(i)))
  })

  it('keeps leaf sizes inside the species band (0.12–0.2 of its leaf size) and uniform over it', () => {
    for (const s of SPECIES) {
      const def = SPECIES_LSYSTEMS[s]
      const scale = leafSpec(def).size
      const { leaves } = buildArchitecture(def, architectureCap(def, MAX_ITERATIONS), MAX_ITERATIONS, SEEDS[3])
      for (const l of leaves.filter((x) => x.src >= 0)) {
        expect(l.size).toBeGreaterThanOrEqual(0.12 * scale)
        expect(l.size).toBeLessThan(0.2 * scale)
      }
    }
    const draws = Array.from({ length: 4000 }, (_, k) => leafNoise(SEEDS[4], k))
    expect(draws.every((u) => u >= 0 && u < 1)).toBe(true)
    expect(draws.reduce((a, u) => a + u, 0) / draws.length).toBeCloseTo(0.5, 1)
  })

  it('seed 0 is the plain per-ordinal stream (the unseeded plant did not change)', () => {
    const def = SPECIES_LSYSTEMS.rose
    const str = generateLSystem(def.axiom, def.rules, 3)
    expect(interpretLSystem(str, def)).toEqual(interpretLSystem(str, def, DEFAULT_PLANT_SEED))
    expect(leafNoise(0, 17)).toBe(leafNoise(0, 17))
    expect(leafNoise(1, 17)).not.toBe(leafNoise(0, 17))
  })

  it('the morph is built from the same seeded value: its leaves are the architecture\'s', () => {
    for (const s of SPECIES) {
      const def = SPECIES_LSYSTEMS[s]
      const cap = architectureCap(def, MAX_ITERATIONS)
      const arch = buildArchitecture(def, cap, MAX_ITERATIONS, SEEDS[2])
      const m = createMorphBuilder(def, SEEDS[2]).morph(cap - 1) // t = 1 is generation `cap`
      expect(m.leafCount, s).toBe(arch.leaves.length)
      expect(m.segmentCount, s).toBe(arch.segments.length)
      arch.leaves.forEach((l, i) => expect(m.leavesTo[i * 7 + 6], `${s} leaf ${i}`).toBeCloseTo(l.size, 5))
      arch.segments.slice(0, 50).forEach((seg, i) => {
        expect(m.segmentsTo[i * 6 + 4], s).toBeCloseTo(seg.end[1], 4)
      })
      // …and another seed's morph differs in its leaves only
      const other = createMorphBuilder(def, SEEDS[3]).morph(cap - 1)
      expect(Array.from(other.segmentsTo), s).toEqual(Array.from(m.segmentsTo))
      expect(Array.from(other.leavesTo), s).not.toEqual(Array.from(m.leavesTo))
    }
  })
})

describe('segments have stable ids', () => {
  const plain: LSystemDef = { ...SPECIES_LSYSTEMS.oak, rules: {}, branchRoll: 0 }

  it('names the segment each one grows from, siblings after a branch included', () => {
    // 0 = trunk, 1 = side branch from 0, 2 = twig on 1, 3 = trunk continues from 0
    const { segments } = interpretLSystem('F[+F[-F]]F', plain)
    expect(segments.map((s) => s.parent)).toEqual([-1, 0, 1, 0])
    expect(segments.map((s) => s.generation)).toEqual([0, 1, 2, 0])
    // a bud draws nothing: what grows after it hangs off the last segment drawn
    expect(interpretLSystem('FX[+F]F', plain).segments.map((s) => s.parent)).toEqual([-1, 0, 0])
  })

  it('is a tree on every species: parents come first and meet their children end to start', () => {
    for (const s of SPECIES) {
      const def = SPECIES_LSYSTEMS[s]
      const { segments } = buildArchitecture(def, architectureCap(def, MAX_ITERATIONS), MAX_ITERATIONS, SEEDS[0])
      let lastSrc = -1
      segments.forEach((seg, id) => {
        expect(seg.parent, `${s} #${id}`).toBeLessThan(id)
        expect(seg.src, `${s} #${id}`).toBeGreaterThan(lastSrc) // id order = order along the string
        lastSrc = seg.src
        if (seg.parent < 0) expect(seg.start).toEqual([0, 0, 0])
        else {
          expect(seg.start, `${s} #${id}`).toEqual(segments[seg.parent].end)
          expect(seg.generation, `${s} #${id}`).toBeGreaterThanOrEqual(segments[seg.parent].generation)
        }
      })
      expect(segments.filter((x) => x.parent < 0)).toHaveLength(1) // one base per plant
    }
  })
})

describe('the budget holds at the age that used to ask for iteration 7', () => {
  /** What the store asked for before the budget: `min(7, floor(age / 3) + 2)`, i.e. 7 from day 15. */
  const oldRequestAt = (age: number) => Math.min(7, Math.floor(age / 3) + 2)

  it('records the cap: bamboo draws 5 iterations (3125 segments), rose 6 (6048), of 8000 allowed', () => {
    expect(oldRequestAt(15)).toBe(7)
    expect(DEFAULT_MAX_SEGMENTS).toBe(8000)
    const bamboo = buildArchitecture(SPECIES_LSYSTEMS.bamboo, oldRequestAt(15), MAX_ITERATIONS, SEEDS[4])
    expect(bamboo).toMatchObject({ iterationsRequested: 7, iterationsApplied: 5, simplified: true, segmentBudget: 8000 })
    expect(bamboo.segments).toHaveLength(3125) // iteration 7 would be 78 125
    expect(bamboo.leaves).toHaveLength(1563)
    expect(bamboo.symbols).toBe(architectureStats(SPECIES_LSYSTEMS.bamboo, 5, MAX_ITERATIONS).symbols) // never rewritten past the cap
    const rose = buildArchitecture(SPECIES_LSYSTEMS.rose, oldRequestAt(30), MAX_ITERATIONS, SEEDS[2])
    expect(rose).toMatchObject({ iterationsRequested: 7, iterationsApplied: 6, simplified: true })
    expect(rose.segments).toHaveLength(6048)
  })

  it('keeps every species inside its budget however much is asked for', () => {
    for (const s of SPECIES) {
      for (const asked of [oldRequestAt(15), oldRequestAt(30), MAX_ITERATIONS, 50]) {
        const arch = buildArchitecture(SPECIES_LSYSTEMS[s], asked, MAX_ITERATIONS, SEEDS[0])
        expect(arch.segments.length, `${s} @${asked}`).toBeLessThanOrEqual(arch.segmentBudget)
        expect(arch.iterationsApplied, `${s} @${asked}`).toBeLessThanOrEqual(architectureCap(SPECIES_LSYSTEMS[s], MAX_ITERATIONS))
        expect(arch.iterationsRequested, `${s} @${asked}`).toBeLessThanOrEqual(MAX_ITERATIONS)
      }
    }
  })

  it('draws no more than the cap when the morph builder is asked for iteration 7', () => {
    const bamboo = createMorphBuilder(SPECIES_LSYSTEMS.bamboo, SEEDS[4]).morph(7)
    expect(bamboo.iterations).toBe(5)
    expect(bamboo.segmentCount).toBe(3125)
  })

  it('holds for the bed grown 30 days: bamboo and rose reach their cap and stop there', () => {
    const weather = { temperature: 22, humidity: 0.6, light: 0.9, precipitation: 3, wind: 1 }
    for (const ind of createPlot().filter((p) => p.species === 'bamboo' || p.species === 'rose')) {
      const grown = stepIndividual(ind, weather, 'loam', 30)
      const def = SPECIES_LSYSTEMS[ind.species as RuleSpecies]
      const cap = architectureCap(def, MAX_ITERATIONS)
      expect(grown.lsystemProgress, ind.species).toBeLessThanOrEqual(cap) // the development clock stops at the budget
      const arch = buildArchitecture(def, stageOf(grown.lsystemProgress), MAX_ITERATIONS, ind.seed)
      expect(arch.iterationsApplied, ind.species).toBe(cap)
      expect(arch.segments.length, ind.species).toBeLessThanOrEqual(arch.segmentBudget)
    }
  })
})

describe('the plant views never roll their own dice', () => {
  /** Source of every module that draws or interprets a plant (tests excluded), comments stripped. */
  function plantSources(): [string, string][] {
    const files = ['src/simulation/LSystem.ts', 'src/simulation/LSystemMorph.ts', 'src/modes/plant/PlantViewer.tsx', 'src/modes/plant/CellularView.tsx'].map((f) =>
      ts.sys.resolvePath(f),
    )
    for (const dir of ['src/simulation/architecture', 'src/modes/plant/drawing', 'src/modes/plant/soil', 'src/modes/plant/cellular']) {
      files.push(...ts.sys.readDirectory(ts.sys.resolvePath(dir), ['.ts', '.tsx']).filter((f) => !/\.test\./.test(f)))
    }
    return files.map((f) => [f, (ts.sys.readFile(f) ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')])
  }

  it('has no Math.random in the interpreter, the morph, the plant views or the roots view', () => {
    const sources = plantSources()
    expect(sources.length).toBeGreaterThan(15) // the scan really found the views
    for (const [file, text] of sources) expect(text, file).not.toMatch(/Math\.random/)
  })
})

// ---------------------------------------------------------------------------
// Pipe model
// ---------------------------------------------------------------------------

describe('pipe model', () => {
  /** Segments of `s` at iteration `n`, with each one's children. */
  const tree = (s: RuleSpecies, n: number) => {
    const { segments } = buildArchitecture(SPECIES_LSYSTEMS[s], n, MAX_ITERATIONS)
    const children: number[][] = segments.map(() => [])
    segments.forEach((seg, i) => seg.parent >= 0 && children[seg.parent].push(i))
    return { segments, children }
  }

  it('conserves area at every fork (Σ child^n = parent^n) and gives every tip the minimum width', () => {
    for (const s of SPECIES) {
      const def = SPECIES_LSYSTEMS[s]
      const n = def.pipeExponent ?? DEFAULT_PIPE_EXPONENT
      expect(n).toBeGreaterThanOrEqual(2)
      expect(n).toBeLessThanOrEqual(2.5)
      const { segments, children } = tree(s, architectureCap(def, MAX_ITERATIONS))
      let forks = 0
      segments.forEach((seg, i) => {
        const kids = children[i].map((c) => segments[c])
        if (kids.length === 0) {
          expect(seg.thickness, `${s} tip ${i}`).toBe(def.thickness)
          expect(seg.endThickness).toBeLessThan(seg.thickness)
          return
        }
        if (kids.length > 1) forks++
        const area = kids.reduce((a, k) => a + Math.pow(k.thickness, n), 0)
        expect(Math.abs(area / Math.pow(seg.thickness, n) - 1), `${s} #${i}`).toBeLessThan(0.01)
        // …and it narrows to exactly the branch that carries on
        expect(seg.endThickness).toBe(Math.max(...kids.map((k) => k.thickness)))
      })
      expect(forks, s).toBeGreaterThan(0)
      expect(Math.min(...segments.map((x) => x.thickness)), s).toBe(def.thickness)
    }
  })

  it('thickens the trunk with every iteration that branches', () => {
    for (const s of SPECIES) {
      const cap = architectureCap(SPECIES_LSYSTEMS[s], MAX_ITERATIONS)
      let last = 0
      for (let n = 2; n <= cap; n++) {
        const base = tree(s, n).segments[0].thickness
        expect(base, `${s}@${n}`).toBeGreaterThan(last * 1.2)
        last = base
      }
    }
  })
})
