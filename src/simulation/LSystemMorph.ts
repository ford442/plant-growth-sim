/**
 * Smooth growth between discrete L-system generations (pure — no Three.js).
 *
 * An L-system only exists at whole iterations: generation n is a string, and
 * generation n + 1 is a *different* string whose turtle path is not a small
 * perturbation of the first (`F → FF` doubles every internal, side branches
 * slide up the stem, new buds open). Rendering `floor(progress)` therefore
 * jumps. This module instead tracks **lineage** through the rewrite, so every
 * vertex of generation n + 1 knows where its ancestor sat in generation n, and
 * the plant can be drawn at any point `t ∈ [0, 1]` of the way between them:
 *
 *  - a segment descended from an `F` and lying on its trunk (outside any
 *    bracket of the replacement, e.g. both Fs of `F → FF`) takes a slot of that
 *    parent. At t = 0 the `m` trunk children tile the parent exactly (nothing
 *    visibly moves at the start of a morph), and they stretch out to their
 *    real size as t → 1;
 *  - a side branch in an `F` replacement (`F → F[+F]F`) starts collapsed at the
 *    point of the parent where its bracket opens, so it peels off the stem;
 *  - a segment descended from a bud (`X`, `A`, …) is *grown from its parent*: it
 *    starts collapsed to a point at the bud and expands uniformly from there,
 *    so a new branch always stays attached to the twig it sprouts from;
 *  - a leaf whose `]` already existed rides its tip from the old place to the
 *    new one; a leaf with no ancestor fades in once its twig has mostly grown.
 *
 * Because every endpoint is the straight-line blend of two well-defined
 * positions, vertices shared between segments stay shared at every t (the
 * plant never tears), and t = 0 / t = 1 reproduce generations n / n + 1
 * exactly, so crossing a generation boundary is continuous.
 *
 * `LSystem.ts` stays the single turtle implementation; this module only
 * post-processes its output. The viewer samples a morph each frame — the
 * simulation itself never sees the interpolation factor.
 */
import {
  DEFAULT_PLANT_SEED,
  architectureCap,
  interpretLSystem,
  type LSystemDef,
  type LSystemRule,
} from './LSystem'

/** Iterations of a freshly sown plant, and the most the model develops. */
export const MIN_ITERATIONS = 2
export const MAX_ITERATIONS = 7
/** Days of ideal growing weather (rate 1) it takes to add one iteration. */
export const DAYS_PER_ITERATION = 3

/**
 * Advance the continuous development stage. `rate` is the weather-driven
 * relative growth rate (0–1, the same factor that scales biomass and height),
 * so architecture develops in lockstep with growth: it slows with the weather,
 * stops when growth stops, and follows pause / speed through `days`.
 *
 * A species passes its own `daysPerIteration` and `ceiling` (`physiology.ts`);
 * the defaults are the global pace and {@link MAX_ITERATIONS}.
 */
export function advanceDevelopment(
  progress: number,
  days: number,
  rate: number,
  daysPerIteration = DAYS_PER_ITERATION,
  ceiling = MAX_ITERATIONS,
): number {
  return Math.min(ceiling, progress + (days * rate) / daysPerIteration)
}

/** Whole iteration shown at the start of the morph that `progress` is in. */
export function stageOf(progress: number): number {
  return Math.min(MAX_ITERATIONS, Math.max(0, Math.floor(progress)))
}

/**
 * Interpolation factor for a morph that starts at `stage`. Clamped rather than
 * wrapped, so a viewer still holding last frame's stage keeps showing the end
 * of its morph (t = 1) until it catches up, instead of snapping backwards.
 */
export function morphFactor(progress: number, stage: number): number {
  return Math.min(1, Math.max(0, progress - stage))
}

/** Floats per leaf in `LSystemMorph.leavesFrom/To` and `sampleLeaves`: position, unit direction, size. */
export const LEAF_STRIDE = 7

/** A new leaf stays hidden until its twig is this far along, then scales in. */
const NEW_LEAF_DELAY = 0.5

export interface LSystemMorph {
  /** Generation shown at t = 0. t = 1 shows `iterations + 1`, or the same one when `isStatic`. */
  iterations: number
  /** True at the final iteration: nothing left to grow, `from` and `to` are the same arrays. */
  isStatic: boolean
  segmentCount: number
  /** Start and end (x, y, z, x, y, z) of each segment at t = 0 and t = 1. */
  segmentsFrom: Float32Array
  segmentsTo: Float32Array
  /**
   * Width of each segment at its start (`thickness`) and at its end (`endThickness`),
   * at t = 0 and t = 1; both are the interpreter's pipe-model widths of that generation.
   * Trunk links tile their ancestor's taper, so at t = 0 the stem is exactly the one
   * drawn before, and thicken from there as the crown they carry branches. A side
   * branch or bud-grown segment starts at 0, so a new twig never pops in at full width.
   */
  thicknessFrom: Float32Array
  thicknessTo: Float32Array
  endThicknessFrom: Float32Array
  endThicknessTo: Float32Array
  /** Id of the segment each one grows from (−1 for the base): ids run depth first, so a subtree is a contiguous id range. */
  segmentParent: Int32Array
  leafCount: number
  /** position (3), unit direction (3), size per leaf at t = 0 and t = 1. */
  leavesFrom: Float32Array
  leavesTo: Float32Array
  /** 1 for leaves with no ancestor in the previous generation (they fade in). */
  leafIsNew: Uint8Array
  /**
   * Who each leaf is: fixed from the generation it is born in, whatever happens to its index and
   * its place in the string afterwards. Anything a leaf keeps for life (its turn in autumn, its
   * colour, whether its shoot flowers) hangs on this. The top bits are
   * its {@link leafBirth}, so sorting by them puts the oldest shoots first; the plant's own tip is 0.
   */
  leafKey: Uint32Array
  /** Last segment drawn before each leaf (never decreasing), which puts the leaf in that segment's subtree range. */
  leafSegment: Int32Array
}

/** Compact, typed-array form of one interpreted generation (the object form is garbage-collected after packing). */
interface Generation {
  str: string
  segPos: Float32Array
  segSrc: Int32Array
  segThick: Float32Array
  segEndThick: Float32Array
  segParent: Int32Array
  leafData: Float32Array
  leafSrc: Int32Array
  leafKey: Uint32Array
  leafSegment: Int32Array
  charPos: Float32Array
  /** symbol index → segment index, or -1 */
  segAt: Int32Array
  /** symbol index → leaf index, or -1 */
  leafAt: Int32Array
  /** symbol index → key of the leaf a `]` closes (see `LSystemMorph.leafKey`) */
  symbolKey: Uint32Array
}

const isDraw = (ch: string) => ch === 'F' || ch === 'G'

/** Bits of a leaf key that tell apart the leaves of one generation; the five above them are the generation. */
export const LEAF_KEY_BITS = 27

/** When a leaf was born: 0 for the plant's own tip, then 1 + the generation that made its shoot. */
export const leafBirth = (key: number) => key >>> LEAF_KEY_BITS

/**
 * Keys for the `]`s of generation `n`: one that was already there keeps its key, a new one is
 * named after its birth (`n` and its place in that generation's string).
 */
function leafKeys(str: string, n: number, before?: { str: string; keys: Uint32Array; parent: Int32Array }): Uint32Array {
  const keys = new Uint32Array(str.length)
  for (let j = 0; j < str.length; j++) {
    if (str[j] !== ']') continue
    const i = before ? before.parent[j] : -1
    keys[j] = before && before.str[i] === ']' ? before.keys[i] : ((n + 1) * 2 ** LEAF_KEY_BITS + ((Math.imul(j + 1, 0x9e3779b1) >>> 0) % 2 ** LEAF_KEY_BITS)) >>> 0
  }
  return keys
}

function buildGeneration(str: string, def: LSystemDef, seed: number, symbolKey: Uint32Array): Generation {
  const { segments, leaves, charPos } = interpretLSystem(str, def, seed)

  const segPos = new Float32Array(segments.length * 6)
  const segSrc = new Int32Array(segments.length)
  const segThick = new Float32Array(segments.length)
  const segEndThick = new Float32Array(segments.length)
  const segParent = new Int32Array(segments.length)
  const segAt = new Int32Array(str.length).fill(-1)
  segments.forEach((s, i) => {
    segPos.set(s.start, i * 6)
    segPos.set(s.end, i * 6 + 3)
    segSrc[i] = s.src
    segThick[i] = s.thickness
    segEndThick[i] = s.endThickness
    segParent[i] = s.parent
    segAt[s.src] = i
  })

  const leafData = new Float32Array(leaves.length * LEAF_STRIDE)
  const leafSrc = new Int32Array(leaves.length)
  const leafKey = new Uint32Array(leaves.length)
  const leafSegment = new Int32Array(leaves.length)
  const leafAt = new Int32Array(str.length).fill(-1)
  let before = -1 // both lists follow the string, so one pass pairs them
  leaves.forEach((l, i) => {
    leafData.set(l.position, i * LEAF_STRIDE)
    leafData.set(l.direction, i * LEAF_STRIDE + 3)
    leafData[i * LEAF_STRIDE + 6] = l.size
    leafSrc[i] = l.src
    if (l.src >= 0) {
      leafAt[l.src] = i
      leafKey[i] = symbolKey[l.src]
    }
    while (before + 1 < segments.length && (l.src < 0 || segments[before + 1].src < l.src)) before++
    leafSegment[i] = Math.max(0, before)
  })

  return { str, segPos, segSrc, segThick, segEndThick, segParent, leafData, leafSrc, leafKey, leafSegment, charPos, segAt, leafAt, symbolKey }
}

/**
 * One parallel rewrite step that also records lineage: `parent[j]` is the index
 * in `str` of the symbol that produced symbol `j` of `next`.
 */
export function rewriteWithParents(
  str: string,
  rules: LSystemRule
): { next: string; parent: Int32Array } {
  const parts: string[] = new Array(str.length)
  let total = 0
  for (let i = 0; i < str.length; i++) {
    const r = rules[str[i]] ?? str[i]
    parts[i] = r
    total += r.length
  }
  const parent = new Int32Array(total)
  let j = 0
  for (let i = 0; i < parts.length; i++) {
    for (let k = parts[i].length; k > 0; k--) parent[j++] = i
  }
  return { next: parts.join(''), parent }
}

/**
 * Where each drawing symbol and `]` of a symbol's replacement hangs on the
 * parent. `trunk` counts the depth-0 drawing symbols; each of those is chain
 * link `at` of `trunk`. Anything inside brackets is a side branch attached
 * after `at` trunk links, as is every leaf (`at` = links before its outermost `[`).
 */
interface ReplacementPlan {
  trunk: number
  draws: { onTrunk: boolean; at: number }[]
  leaves: number[]
}

function planReplacement(rep: string): ReplacementPlan {
  const draws: ReplacementPlan['draws'] = []
  const leaves: number[] = []
  let trunk = 0
  let depth = 0
  let attach = 0
  for (const ch of rep) {
    if (ch === '[') {
      if (depth === 0) attach = trunk
      depth++
    } else if (ch === ']') {
      if (depth > 0) depth--
      leaves.push(attach)
    } else if (isDraw(ch)) {
      if (depth === 0) draws.push({ onTrunk: true, at: trunk++ })
      else draws.push({ onTrunk: false, at: attach })
    }
  }
  return { trunk, draws, leaves }
}

/** Morph between two interpreted generations a (n) and b (n + 1 = rewrite(a)). */
function morphBetween(
  iterations: number,
  a: Generation,
  b: Generation,
  parent: Int32Array,
  rules: LSystemRule
): LSystemMorph {
  const plans = new Map<string, ReplacementPlan>()
  const planFor = (ch: string) => {
    let plan = plans.get(ch)
    if (!plan) {
      plan = planReplacement(rules[ch] ?? ch)
      plans.set(ch, plan)
    }
    return plan
  }

  // --- segments -----------------------------------------------------------
  const segCount = b.segSrc.length
  const segFrom = new Float32Array(segCount * 6)
  // 0 unless the segment tiles an existing one
  const thickFrom = new Float32Array(segCount)
  const endThickFrom = new Float32Array(segCount)
  let lastParent = -1
  let slot = 0
  for (let j = 0; j < segCount; j++) {
    const i = parent[b.segSrc[j]]
    // children of one parent are consecutive, in order: slot = rank among them
    if (i === lastParent) slot++
    else {
      lastParent = i
      slot = 0
    }
    const pj = a.segAt[i]
    const o = j * 6
    if (pj >= 0) {
      const plan = planFor(a.str[i])
      const link = plan.draws[slot]
      const p = pj * 6
      // trunk links tile the parent; side branches collapse onto their attachment point
      const m = Math.max(1, plan.trunk)
      const t0 = link.at / m
      const t1 = link.onTrunk ? (link.at + 1) / m : t0
      for (let c = 0; c < 3; c++) {
        const s = a.segPos[p + c]
        const d = a.segPos[p + 3 + c] - s
        segFrom[o + c] = s + d * t0
        segFrom[o + 3 + c] = s + d * t1
      }
      if (link.onTrunk) {
        const w = a.segThick[pj]
        const dw = a.segEndThick[pj] - w
        thickFrom[j] = w + dw * t0
        endThickFrom[j] = w + dw * t1
      }
    } else {
      // grown from a bud: collapsed onto the bud's position
      for (let c = 0; c < 3; c++) {
        const v = a.charPos[i * 3 + c]
        segFrom[o + c] = v
        segFrom[o + 3 + c] = v
      }
    }
  }

  // --- leaves -------------------------------------------------------------
  const leafCount = b.leafSrc.length
  const leavesFrom = new Float32Array(leafCount * LEAF_STRIDE)
  const leafIsNew = new Uint8Array(leafCount)
  const aTip = a.leafSrc.length > 0 && a.leafSrc[a.leafSrc.length - 1] === -1 ? a.leafSrc.length - 1 : -1
  lastParent = -1
  let leafSlot = 0
  for (let j = 0; j < leafCount; j++) {
    const src = b.leafSrc[j]
    const i = src >= 0 ? parent[src] : -1
    if (i === lastParent) leafSlot++
    else {
      lastParent = i
      leafSlot = 0
    }
    const pl = src >= 0 ? a.leafAt[i] : aTip
    const o = j * LEAF_STRIDE
    if (pl >= 0) {
      for (let c = 0; c < LEAF_STRIDE; c++) leavesFrom[o + c] = a.leafData[pl * LEAF_STRIDE + c]
    } else {
      // no ancestor: sprout where its twig does (the bud, or the point of the
      // parent segment the bracket opened at), same heading, zero size
      const pj = i >= 0 ? a.segAt[i] : -1
      if (pj >= 0) {
        const plan = planFor(a.str[i])
        const t = (plan.leaves[leafSlot] ?? 0) / Math.max(1, plan.trunk)
        for (let c = 0; c < 3; c++) {
          const s = a.segPos[pj * 6 + c]
          leavesFrom[o + c] = s + (a.segPos[pj * 6 + 3 + c] - s) * t
        }
      } else {
        for (let c = 0; c < 3; c++) leavesFrom[o + c] = i >= 0 ? a.charPos[i * 3 + c] : 0
      }
      for (let c = 3; c < 6; c++) leavesFrom[o + c] = b.leafData[o + c]
      leavesFrom[o + 6] = 0
      leafIsNew[j] = 1
    }
  }

  return {
    iterations,
    isStatic: false,
    segmentCount: segCount,
    segmentsFrom: segFrom,
    segmentsTo: b.segPos,
    thicknessFrom: thickFrom,
    thicknessTo: b.segThick,
    endThicknessFrom: endThickFrom,
    endThicknessTo: b.segEndThick,
    segmentParent: b.segParent,
    leafCount,
    leavesFrom,
    leavesTo: b.leafData,
    leafIsNew,
    leafKey: b.leafKey,
    leafSegment: b.leafSegment,
  }
}

function staticMorph(iterations: number, g: Generation): LSystemMorph {
  return {
    iterations,
    isStatic: true,
    segmentCount: g.segSrc.length,
    segmentsFrom: g.segPos,
    segmentsTo: g.segPos,
    thicknessFrom: g.segThick,
    thicknessTo: g.segThick,
    endThicknessFrom: g.segEndThick,
    endThicknessTo: g.segEndThick,
    segmentParent: g.segParent,
    leafCount: g.leafSrc.length,
    leavesFrom: g.leafData,
    leavesTo: g.leafData,
    leafIsNew: new Uint8Array(g.leafSrc.length),
    leafKey: g.leafKey,
    leafSegment: g.leafSegment,
  }
}

export interface MorphBuilder {
  /** The morph from `iterations` to `iterations + 1` (a static pose at the species' budget cap, `architectureCap`). */
  morph(iterations: number): LSystemMorph
}

/**
 * Builds morphs for one plant: a species and the seed its leaf sizes come from
 * (`Individual.seed`; the same seed and iteration always give the same plant).
 * Generations are cached in compact form, so advancing from morph n to n + 1 only
 * has to interpret one new generation.
 */
export function createMorphBuilder(def: LSystemDef, seed: number = DEFAULT_PLANT_SEED): MorphBuilder {
  const gens = new Map<number, Generation>()
  const cap = architectureCap(def, MAX_ITERATIONS)

  /** Generation `n`, rewritten from the axiom: the keys need every birth on the way. */
  const generation = (n: number) => {
    let g = gens.get(n)
    if (!g) {
      let str = def.axiom
      let keys = leafKeys(str, 0)
      for (let k = 1; k <= n; k++) {
        const { next, parent } = rewriteWithParents(str, def.rules)
        keys = leafKeys(next, k, { str, keys, parent })
        str = next
      }
      g = buildGeneration(str, def, seed, keys)
      gens.set(n, g)
    }
    return g
  }

  return {
    morph(iterations) {
      const n = Math.max(0, Math.min(cap, Math.floor(iterations)))
      const a = generation(n)
      let result: LSystemMorph
      if (n >= cap) {
        result = staticMorph(n, a)
      } else {
        const { next, parent } = rewriteWithParents(a.str, def.rules)
        let b = gens.get(n + 1)
        if (!b) {
          b = buildGeneration(next, def, seed, leafKeys(next, n + 1, { str: a.str, keys: a.symbolKey, parent }))
          gens.set(n + 1, b)
        }
        result = morphBetween(n, a, b, parent, def.rules)
      }
      // the next morph needs n + 1 and (freshly) n + 2; nothing older
      for (const k of [...gens.keys()]) if (k < n || k > n + 1) gens.delete(k)
      return result
    },
  }
}

const smoothstep = (e0: number, e1: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return u * u * (3 - 2 * u)
}

/** Write the branch pose at `t` into `out` (same layout as `segmentsTo`). */
export function sampleSegments(m: LSystemMorph, t: number, out: Float32Array): void {
  const a = m.segmentsFrom
  const b = m.segmentsTo
  if (m.isStatic) {
    out.set(b)
    return
  }
  const k = Math.min(1, Math.max(0, t))
  for (let i = 0; i < b.length; i++) out[i] = a[i] + (b[i] - a[i]) * k
}

function blend(m: LSystemMorph, a: Float32Array, b: Float32Array, t: number, out: Float32Array): void {
  if (m.isStatic) {
    out.set(b)
    return
  }
  const k = Math.min(1, Math.max(0, t))
  for (let i = 0; i < b.length; i++) out[i] = a[i] + (b[i] - a[i]) * k
}

/** Write each segment's width at its start at `t` into `out` (one float per segment). */
export function sampleThickness(m: LSystemMorph, t: number, out: Float32Array): void {
  blend(m, m.thicknessFrom, m.thicknessTo, t, out)
}

/** The same for the width at its end. */
export function sampleEndThickness(m: LSystemMorph, t: number, out: Float32Array): void {
  blend(m, m.endThicknessFrom, m.endThicknessTo, t, out)
}

/**
 * Write the leaf pose at `t` into `out` (`LEAF_STRIDE` floats per leaf).
 * Direction is blended and re-normalised; a leaf with no ancestor scales in
 * over the second half of the morph, once the twig carrying it has grown.
 */
export function sampleLeaves(m: LSystemMorph, t: number, out: Float32Array): void {
  const a = m.leavesFrom
  const b = m.leavesTo
  if (m.isStatic) {
    out.set(b)
    return
  }
  const k = Math.min(1, Math.max(0, t))
  const grow = smoothstep(NEW_LEAF_DELAY, 1, k)
  for (let j = 0; j < m.leafCount; j++) {
    const o = j * LEAF_STRIDE
    out[o] = a[o] + (b[o] - a[o]) * k
    out[o + 1] = a[o + 1] + (b[o + 1] - a[o + 1]) * k
    out[o + 2] = a[o + 2] + (b[o + 2] - a[o + 2]) * k

    let dx = a[o + 3] + (b[o + 3] - a[o + 3]) * k
    let dy = a[o + 4] + (b[o + 4] - a[o + 4]) * k
    let dz = a[o + 5] + (b[o + 5] - a[o + 5]) * k
    // (sqrt of the sum of squares: Math.hypot is several times slower and this runs per leaf per frame)
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (len > 1e-6) {
      dx /= len
      dy /= len
      dz /= len
    } else {
      dx = b[o + 3]
      dy = b[o + 4]
      dz = b[o + 5]
    }
    out[o + 3] = dx
    out[o + 4] = dy
    out[o + 5] = dz

    out[o + 6] = m.leafIsNew[j] ? b[o + 6] * grow : a[o + 6] + (b[o + 6] - a[o + 6]) * k
  }
}
