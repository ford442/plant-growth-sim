import { describe, expect, it, vi } from 'vitest'
import { LEAF_STRIDE, MAX_ITERATIONS, leafBirth, sampleEndThickness, sampleLeaves, sampleSegments, sampleThickness, type LSystemMorph } from '../LSystemMorph'
import type { Segment } from '../LSystem'
import { SPECIES_FORMS, type FormSpecies } from './form'
import { createFormMorphBuilder } from './formMorph'
import { growArchitecture } from './grow'

const FORMS = Object.keys(SPECIES_FORMS) as FormSpecies[]
const STAGES = Array.from({ length: MAX_ITERATIONS + 1 }, (_, n) => n)
const SEED = 11
/** Most segments a plant may take, per species. */
const BUDGET: Record<FormSpecies, number> = { sunflower: 200 }

const length = (s: Segment) => Math.hypot(...s.end.map((v, c) => v - s.start[c]))
const topOf = (segments: Segment[]) => Math.max(...segments.map((s) => s.end[1]))

/** FNV-1a over the float32 bytes of every end point. */
function checksum(segments: Segment[]): string {
  let h = 0x811c9dc5
  for (const byte of new Uint8Array(Float32Array.from(segments.flatMap((s) => s.end)).buffer)) h = Math.imul(h ^ byte, 0x01000193)
  return (h >>> 0).toString(16)
}

describe('the sunflower', () => {
  const { segments, leaves } = growArchitecture(SPECIES_FORMS.sunflower, SEED, MAX_ITERATIONS)
  const stem = segments.filter((s) => s.generation === 0)

  it('is one unbranched stem with about thirty leaves and a single tip', () => {
    stem.forEach((s, i) => expect(s.parent).toBe(i === 0 ? -1 : segments.indexOf(stem[i - 1])))
    expect(new Set(segments.map((s) => s.generation))).toEqual(new Set([0, 1])) // a stem and petioles
    expect(leaves.length).toBeGreaterThanOrEqual(25)
    expect(leaves.length).toBeLessThanOrEqual(35)
    expect(leaves.filter((l) => leafBirth(l.src) === 0)).toHaveLength(1)
    expect(leaves.at(-1)!.position).toEqual(stem.at(-1)!.end) // where the head opens: the top of the stem
    expect(topOf(segments)).toBe(stem.at(-1)!.end[1])
  })

  it('has its largest leaves half way up and the smallest at the ends', () => {
    const sizes = leaves.slice(0, -1).map((l) => l.size)
    const largest = sizes.indexOf(Math.max(...sizes)) / sizes.length
    expect(largest).toBeGreaterThan(0.3)
    expect(largest).toBeLessThan(0.7)
    expect(Math.max(...sizes)).toBeGreaterThan(2 * Math.max(sizes[0], sizes.at(-1)!))
  })

  it('sets its first leaves in crossed pairs and the rest in a golden spiral', () => {
    const turns = leaves.slice(0, -1).map((l) => (Math.atan2(l.direction[2], l.direction[0]) * 180) / Math.PI)
    const apart = (a: number, b: number) => Math.abs(((turns[b] - turns[a] + 540) % 360) - 180)
    expect(apart(0, 1)).toBeCloseTo(180, 5)
    expect(apart(0, 2)).toBeCloseTo(90, 5)
    for (let i = 6; i < turns.length - 1; i++) expect(apart(i, i + 1)).toBeCloseTo(137.5, 5)
  })

  it('stands on a stem a few hundredths as wide as it is tall', () => {
    const width = segments[0].thickness / topOf(segments)
    expect(width).toBeGreaterThan(0.012)
    expect(width).toBeLessThan(0.035)
  })
})

describe.each(FORMS)('%s keeps the contract every view reads', (species) => {
  const form = SPECIES_FORMS[species]
  const grown = STAGES.map((n) => growArchitecture(form, SEED, n))

  it('stays in its budget, and short enough that its leaves are drawn at their own size', () => {
    for (const { segments } of grown) {
      expect(segments.length).toBeLessThan(BUDGET[species])
      expect(topOf(segments)).toBeLessThanOrEqual(2) // `foliageScale` starts above it
    }
  })

  it('is a tree with parents first, every subtree a run of ids, and children that start where the parent ends', () => {
    for (const { segments } of grown) {
      const end = segments.map((_, i) => i) // last id of each subtree
      for (let i = segments.length - 1; i > 0; i--) {
        const { parent, start } = segments[i]
        expect(parent).toBeGreaterThanOrEqual(0)
        expect(parent).toBeLessThan(i)
        expect(start).toEqual(segments[parent].end)
        end[parent] = Math.max(end[parent], end[i])
      }
      expect(segments[0]).toMatchObject({ parent: -1, start: [0, 0, 0] })
      // depth first: the parent of `i` is the segment before it or one of that one's ancestors
      segments.forEach(({ parent }, i) => {
        let a = i - 1
        while (a > parent) a = segments[a].parent
        expect(a).toBe(parent)
      })
    }
  })

  it('names every part once, and puts each leaf at the end of its segment, in order', () => {
    for (const { segments, leaves } of grown) {
      expect(new Set(segments.map((s) => s.src)).size).toBe(segments.length)
      expect(new Set(leaves.map((l) => l.src)).size).toBe(leaves.length)
      leaves.forEach((l, j) => {
        expect(l.position).toEqual(segments[l.segment].end)
        expect(l.src).toBeLessThan(2 ** 32)
        expect(Math.hypot(...l.direction)).toBeCloseTo(1, 12)
        if (j > 0) expect(l.segment).toBeGreaterThan(leaves[j - 1].segment)
      })
      expect(leaves.at(-1)!.segment).toBe(segments.length - 1)
    }
  })

  it('never loses, shortens or thins a part as it grows', () => {
    for (let n = 1; n < grown.length; n++) {
      const now = new Map(grown[n].segments.map((s) => [s.src, s]))
      for (const was of grown[n - 1].segments) {
        const is = now.get(was.src)!
        expect(length(is)).toBeGreaterThanOrEqual(length(was) - 1e-12)
        expect(is.thickness).toBeGreaterThanOrEqual(was.thickness - 1e-12)
      }
      const blades = new Map(grown[n].leaves.map((l) => [l.src, l.size]))
      for (const was of grown[n - 1].leaves) expect(blades.get(was.src)).toBeGreaterThanOrEqual(was.size - 1e-12)
      expect(topOf(grown[n].segments)).toBeGreaterThan(topOf(grown[n - 1].segments))
    }
  })

  it('is the same plant every time, and another seed only has other leaf sizes', () => {
    const random = vi.spyOn(Math, 'random')
    expect(growArchitecture(form, SEED, 5)).toEqual(grown[5])
    const other = growArchitecture(form, SEED + 1, 5)
    expect(random).not.toHaveBeenCalled()
    random.mockRestore()
    expect(other.segments).toEqual(grown[5].segments)
    expect(other.leaves.map((l) => [l.position, l.direction, l.src])).toEqual(grown[5].leaves.map((l) => [l.position, l.direction, l.src]))
    expect(other.leaves.map((l) => l.size)).not.toEqual(grown[5].leaves.map((l) => l.size))
  })

  it('pins its size and shape at every stage', () => {
    expect(grown.map(({ segments, leaves }, n) => `${n}: ${segments.length} segments, ${leaves.length} leaves, ${checksum(segments)}`)).toMatchSnapshot()
  })
})

/** The pose at `t` by name: what a segment and a leaf look like, whatever their index. */
function posed(m: LSystemMorph, names: { segments: number[]; leaves: number[] }, t: number) {
  const points = new Float32Array(m.segmentCount * 6)
  const width = new Float32Array(m.segmentCount)
  const endWidth = new Float32Array(m.segmentCount)
  const leaves = new Float32Array(m.leafCount * LEAF_STRIDE)
  sampleSegments(m, t, points)
  sampleThickness(m, t, width)
  sampleEndThickness(m, t, endWidth)
  sampleLeaves(m, t, leaves)
  return {
    points,
    segments: new Map(names.segments.map((name, i) => [name, [...points.subarray(i * 6, i * 6 + 6), width[i], endWidth[i]]])),
    leaves: new Map(names.leaves.map((name, j) => [name, [...leaves.subarray(j * LEAF_STRIDE, (j + 1) * LEAF_STRIDE)]])),
  }
}

describe.each(FORMS)('%s grows without a pop', (species) => {
  const form = SPECIES_FORMS[species]
  const builder = createFormMorphBuilder(form, SEED)
  const namesAt = (n: number) => {
    const { segments, leaves } = growArchitecture(form, SEED, Math.min(n, MAX_ITERATIONS))
    return { segments: segments.map((s) => s.src), leaves: leaves.map((l) => l.src) }
  }

  it('t = 1 of a stage is t = 0 of the next, and what is new there has no size yet', () => {
    for (let n = 0; n < MAX_ITERATIONS; n++) {
      const end = posed(builder.morph(n), namesAt(n + 1), 1)
      const start = posed(builder.morph(n + 1), namesAt(n + 2), 0)
      for (const [name, was] of end.segments) expect(start.segments.get(name), `segment ${name} at ${n + 1}`).toEqual(was)
      // (a blend of directions is normalised again, which may move the last bit)
      for (const [name, was] of end.leaves) was.forEach((v, k) => expect(start.leaves.get(name)![k], `leaf ${name} at ${n + 1}`).toBeCloseTo(v, 6))
      for (const [name, s] of start.segments) if (!end.segments.has(name)) expect(s.slice(0, 3)).toEqual(s.slice(3, 6))
      for (const [name, l] of start.leaves) if (!end.leaves.has(name)) expect(l[6]).toBe(0)
    }
  })

  it('stays in one piece on the way', () => {
    for (let n = 0; n < MAX_ITERATIONS; n++) {
      const m = builder.morph(n)
      const { points } = posed(m, namesAt(n + 1), 0.37)
      for (let i = 1; i < m.segmentCount; i++) {
        const p = m.segmentParent[i]
        expect([...points.subarray(i * 6, i * 6 + 3)]).toEqual([...points.subarray(p * 6 + 3, p * 6 + 6)])
      }
    }
  })

  it('stands still at the last stage, and past it', () => {
    const last = builder.morph(MAX_ITERATIONS)
    expect(last.isStatic).toBe(true)
    expect(last.segmentsFrom).toEqual(last.segmentsTo)
    expect(last.leavesFrom).toEqual(last.leavesTo)
    expect(builder.morph(MAX_ITERATIONS + 3)).toEqual(last)
  })
})
