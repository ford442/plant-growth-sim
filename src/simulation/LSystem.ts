/**
 * Simple L-system for plant architecture.
 * Supports turtle graphics interpretation in 3D.
 */

import type { FormSpecies } from './architecture/form'
import type { SpeciesId } from './species'

export interface LSystemRule {
  [symbol: string]: string
}

/** What a species is made of, however its shape is grown: an {@link LSystemDef} or a `SpeciesForm` (`architecture/form.ts`). */
export interface PlantBody {
  /**
   * Width of a twig tip, the unit of the pipe model: every other segment is as thick as
   * the tips it carries make it ({@link pipeThickness}).
   */
  thickness: number
  /**
   * Exponent `n` of the pipe model, `width_parent^n = Σ width_child^n`. 2 conserves
   * cross-section area (da Vinci's rule); up to ~2.5 gives a slimmer trunk for the same
   * crown. Default {@link DEFAULT_PIPE_EXPONENT}.
   */
  pipeExponent?: number
  color: string // hex for stem
  leafColor?: string
  /** Leaf form for this species; see {@link LeafSpec}. Missing fields fall back to {@link DEFAULT_LEAF}. */
  leaf?: Partial<LeafSpec>
}

export interface LSystemDef extends PlantBody {
  axiom: string
  rules: LSystemRule
  angle: number // degrees
  length: number
  lengthDecay: number
  /**
   * Roll (degrees) the turtle takes about its heading each time a branch opens
   * (`[`). With only `+`/`-` in the rules every branch would stay in one plane;
   * a roll between levels turns the planes against each other so the crown fills
   * out in 3D. Default {@link DEFAULT_BRANCH_ROLL} (the golden angle, as in
   * spiral phyllotaxis); 0 keeps the plant planar.
   */
  branchRoll?: number
  /**
   * Segment budget for one plant. The drawn architecture stops rewriting at the
   * last iteration that stays within it (see {@link architectureCap}); the sim's
   * development clock keeps running. Default {@link DEFAULT_MAX_SEGMENTS}.
   */
  maxSegments?: number
  /** Hard iteration cap on top of the segment budget (optional). */
  maxIterations?: number
}

export type LeafShape = 'ovate' | 'heart' | 'lanceolate' | 'lobed' | 'pinnate'

/**
 * The leaf of a species: how big, what outline, and how it sits on its twig.
 * Shape fields (`shape`, `aspect`, `fold`, `curl`) build the shared blade mesh
 * (`modes/plant/drawing/leafGeometry.ts`); `size` and `spread` are applied by the
 * turtle, so they live in the simulation output rather than in the view.
 */
export interface LeafSpec {
  shape: LeafShape
  /** Blade length ÷ width. */
  aspect: number
  /** Multiplier on the leaf's base scale (1 ≈ a 0.17–0.28 long blade). */
  size: number
  /** Degrees the blade opens away from its twig's (or petiole's) heading (0 = along it, 90 = square to it). */
  spread: number
  /** How far the edges fold down from the midrib, as a fraction of the half-width. */
  fold: number
  /** How far the tip droops, as a fraction of the blade length. */
  curl: number
}

export const DEFAULT_BRANCH_ROLL = 137.5
export const DEFAULT_PIPE_EXPONENT = 2
/** A twig narrows to this fraction of its own width at its free end. */
export const TIP_TAPER = 0.5
/** Length of a blade of `Leaf.size` 1, plant units. */
export const BLADE_LENGTH = 1.4
/** `Leaf.size` of a typical leaf, for a `LeafSpec.size` of 1: the middle of the turtle's band. */
export const MEAN_LEAF_SIZE = 0.16
export const DEFAULT_LEAF: LeafSpec = {
  shape: 'ovate',
  aspect: 1.4,
  size: 1,
  spread: 40,
  fold: 0.12,
  curl: 0.1,
}

/** A species' leaf with every field filled in. */
export function leafSpec(def: Pick<PlantBody, 'leaf'>): LeafSpec {
  return { ...DEFAULT_LEAF, ...def.leaf }
}

/** The species still grown from rewriting rules; the others have a form (`architecture/form.ts`). */
export type RuleSpecies = Exclude<SpeciesId, FormSpecies>

export const SPECIES_LSYSTEMS: Record<RuleSpecies, LSystemDef> = {
  oak: {
    axiom: 'A',
    rules: {
      A: 'F[+A][-A]FA',
      F: 'FF',
    },
    angle: 28,
    length: 0.45,
    lengthDecay: 0.78,
    thickness: 0.13,
    pipeExponent: 2,
    color: '#4a3020',
    leafColor: '#2e6b2e',
    leaf: { shape: 'lobed', aspect: 1.7, size: 2, spread: 38, fold: 0.14, curl: 0.08 },
  },
  rose: {
    axiom: 'X',
    rules: {
      X: 'F-[[X]+X]+F[+FX]-X',
      F: 'FF',
    },
    angle: 22.5,
    length: 0.28,
    lengthDecay: 0.82,
    thickness: 0.072,
    pipeExponent: 2.2,
    color: '#5c3d2e',
    leafColor: '#3a7a3a',
    leaf: { shape: 'ovate', aspect: 1.5, size: 1.4, spread: 42, fold: 0.2, curl: 0.12 },
  },
  fern: {
    axiom: 'X',
    rules: {
      X: 'F+[[X]-X]-F[-FX]+X',
      F: 'FF',
    },
    angle: 22.5,
    length: 0.3,
    lengthDecay: 0.8,
    thickness: 0.085,
    pipeExponent: 2.3,
    color: '#3a5a2a',
    leafColor: '#4a9a4a',
    leaf: { shape: 'pinnate', aspect: 4.2, size: 1.7, spread: 22, fold: 0.04, curl: 0.3 },
  },
  bamboo: {
    axiom: 'F',
    rules: {
      F: 'F[+F]F[-F]F',
    },
    angle: 18,
    length: 0.5,
    lengthDecay: 0.9,
    thickness: 0.14,
    pipeExponent: 2.5,
    color: '#5a6a3a',
    leafColor: '#5a9a4a',
    leaf: { shape: 'lanceolate', aspect: 5.5, size: 1.5, spread: 30, fold: 0.18, curl: 0.14 },
  },
  ivy: {
    axiom: 'X',
    rules: {
      X: 'F[+X]F[-X]FX',
      F: 'F',
    },
    angle: 32,
    length: 0.25,
    lengthDecay: 0.88,
    thickness: 0.026,
    pipeExponent: 2.5,
    color: '#4a3a2a',
    leafColor: '#3a8a3a',
    leaf: { shape: 'heart', aspect: 1.05, size: 1.3, spread: 56, fold: 0.06, curl: 0.05 },
  },
}

/** Default per-plant segment budget: a few thousand, so three plants in the macro bed stay interactive. */
export const DEFAULT_MAX_SEGMENTS = 8000

export interface ArchitectureStats {
  /** Iteration actually drawn. */
  iterations: number
  symbols: number
  segments: number
  leaves: number
  /** True when the budget held the plant below the requested iteration. */
  simplified: boolean
}

/**
 * Symbol counts of the string after `iterations` rewrites, without building it:
 * a count per symbol is rewritten through the rules. Exact (integers stay well
 * under 2^53 for any budgeted plant).
 */
function countSymbols(def: LSystemDef, iterations: number): Map<string, number> {
  let counts = new Map<string, number>()
  for (const ch of def.axiom) counts.set(ch, (counts.get(ch) ?? 0) + 1)
  for (let i = 0; i < iterations; i++) {
    const next = new Map<string, number>()
    for (const [ch, n] of counts) {
      for (const c of def.rules[ch] ?? ch) next.set(c, (next.get(c) ?? 0) + n)
    }
    counts = next
  }
  return counts
}

function statsAt(def: LSystemDef, iterations: number) {
  const c = countSymbols(def, iterations)
  let symbols = 0
  for (const n of c.values()) symbols += n
  return {
    symbols,
    segments: (c.get('F') ?? 0) + (c.get('G') ?? 0),
    leaves: (c.get(']') ?? 0) + 1, // one per closed shoot plus the apex
  }
}

/**
 * The highest iteration (≤ `ceiling`) this species draws: the last one whose
 * segment count fits `maxSegments`, further limited by `maxIterations`.
 */
export function architectureCap(def: LSystemDef, ceiling: number): number {
  const budget = def.maxSegments ?? DEFAULT_MAX_SEGMENTS
  const hard = Math.min(ceiling, def.maxIterations ?? ceiling)
  let n = 0
  while (n < hard && statsAt(def, n + 1).segments <= budget) n++
  return n
}

/** What gets drawn when the sim asks for `requested` iterations (clamped to `ceiling`). */
export function architectureStats(def: LSystemDef, requested: number, ceiling: number): ArchitectureStats {
  const want = Math.max(0, Math.min(ceiling, Math.floor(requested)))
  const iterations = Math.min(want, architectureCap(def, ceiling))
  return { iterations, ...statsAt(def, iterations), simplified: iterations < want }
}

export function generateLSystem(axiom: string, rules: LSystemRule, iterations: number): string {
  let current = axiom
  for (let i = 0; i < iterations; i++) {
    let next = ''
    for (const ch of current) {
      next += rules[ch] ?? ch
    }
    current = next
  }
  return current
}

/**
 * The turtle is a right-handed frame, not yaw/pitch angles: `h` is where it is
 * heading, `l` its left and `u` its up (initially +Y, −X and +Z). Angles about a
 * fixed pitch break at the pole — started pointing straight up, yaw `+`/`-` had no
 * sideways effect and every plant grew as one line — while turning the frame about
 * its own axes has no preferred direction.
 */
export interface TurtleState {
  x: number
  y: number
  z: number
  h: [number, number, number]
  l: [number, number, number]
  u: [number, number, number]
  length: number
  /** Index of the segment the turtle stands at the end of (−1 before the first). Restored with the rest of the frame at `]`. */
  seg: number
}

/** Rotate frame vectors `a` and `b` by `angle` in their shared plane: a' = a·cos + b·sin, b' = b·cos − a·sin. */
function turn(a: [number, number, number], b: [number, number, number], angle: number): void {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  for (let k = 0; k < 3; k++) {
    const ak = a[k]
    a[k] = ak * c + b[k] * s
    b[k] = b[k] * c - ak * s
  }
}

/**
 * One drawn twig. Its **id is its index** in `Interpretation.segments`, which is the
 * order the drawing symbols appear along the string, so `src` rises with it.
 */
export interface Segment {
  start: [number, number, number]
  end: [number, number, number]
  /** Width at `start`, from the pipe model ({@link pipeThickness}). */
  thickness: number
  /** Width at `end`: that of the thickest segment growing on from here, or a point-ish tip ({@link TIP_TAPER}). */
  endThickness: number
  /** Branching order (bracket depth in a string; 0 = trunk). */
  generation: number
  /** Index of the drawing symbol (`F`/`G`) that produced this segment; in a grown plant, its name from stage to stage. */
  src: number
  /**
   * Id of the segment this one grows from: the one the turtle stood at the end of
   * when it was drawn (a branch opened by `[` hangs off the segment before the
   * bracket), or −1 for the base. Always smaller than its own id, and this
   * segment's `start` is exactly its parent's `end`.
   */
  parent: number
}

export interface Leaf {
  position: [number, number, number]
  direction: [number, number, number]
  size: number
  /** Index of the `]` that placed this leaf, or -1 for the final leaf at the plant tip; in a grown plant, its `leafKey`. */
  src: number
}

export interface Interpretation {
  segments: Segment[]
  leaves: Leaf[]
  /**
   * Turtle position (x, y, z) just before each symbol of the string executes,
   * 3 floats per symbol. For a non-drawing symbol such as `X` this is where the
   * bud sits, which is what `LSystemMorph` grows new branches out of.
   */
  charPos: Float32Array
}

/**
 * Deterministic stand-in for Math.random(): the same integer always hashes to
 * the same number in [0, 1), so a generation interprets identically every time
 * and two generations can be morphed into each other. Seeded callers go through
 * {@link leafNoise}.
 */
export function hash01(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/**
 * Seed of an interpretation nobody seeded (unit tests, tools): the leaf stream a
 * plant had before it carried its own seed. A plant's real seed is its
 * `Individual.seed` (`simulation/plot.ts`); views pass it down, never invent one.
 */
export const DEFAULT_PLANT_SEED = 0

/**
 * Uniform [0, 1) for leaf number `ordinal` of the plant grown from `seed`.
 * Counter-based (a hash of the pair, not a stream that has to be replayed), so a
 * leaf's size depends only on its seed and its place in the string: the same seed
 * and iteration give the same leaves, in any order, on any device, and another
 * seed gives another plant. Seed 0 is {@link DEFAULT_PLANT_SEED}, the plain `hash01(ordinal)` stream.
 */
export function leafNoise(seed: number, ordinal: number): number {
  return hash01((Math.imul(seed, 0x9e3779b1) + ordinal) | 0)
}

/**
 * Pipe model (Shinozaki; da Vinci's rule for `n` = 2): a stem is a bundle of the pipes
 * that feed the twigs above it, so `thickness_parent^n = Σ thickness_child^n`, with every
 * tip at the species' own `thickness`. Unrolled, a segment's width is
 * `tip × (tips it carries)^(1/n)`, which is counted here in one walk from the tips back
 * along the `parent` links (a parent's id is always smaller than its children's).
 *
 * Each segment also gets the width it narrows to at its far end: the thickest segment
 * that grows on from there, so the trunk line is continuous through every fork.
 * A tip is one pipe unless `pipes` says how many it needs (by segment id; read at the tips only).
 *
 * Writes `thickness` / `endThickness` in place; called once per interpretation.
 */
export function pipeThickness(segments: Segment[], def: Pick<PlantBody, 'thickness' | 'pipeExponent'>, pipes?: readonly number[]): void {
  const power = 1 / (def.pipeExponent ?? DEFAULT_PIPE_EXPONENT)
  const tips = new Float64Array(segments.length)
  for (const s of segments) s.endThickness = 0
  for (let i = segments.length - 1; i >= 0; i--) {
    const s = segments[i]
    if (tips[i] === 0) {
      tips[i] = pipes ? pipes[i] : 1 // nothing grows on from here
      s.endThickness = def.thickness * Math.pow(tips[i], power) * TIP_TAPER
    }
    s.thickness = def.thickness * Math.pow(tips[i], power)
    if (s.parent < 0) continue
    tips[s.parent] += tips[i]
    const parent = segments[s.parent]
    parent.endThickness = Math.max(parent.endThickness, s.thickness)
  }
}

/**
 * Walk the turtle over `str`. Pure and deterministic: the geometry follows from
 * the string and `def`, and the only chance in it, each leaf's size, is drawn from
 * `seed` ({@link leafNoise}) — never from `Math.random`.
 */
export function interpretLSystem(str: string, def: LSystemDef, seed: number = DEFAULT_PLANT_SEED): Interpretation {
  const segments: Segment[] = []
  const leaves: Leaf[] = []
  const stack: TurtleState[] = []
  const charPos = new Float32Array(str.length * 3)

  let state: TurtleState = {
    x: 0,
    y: 0,
    z: 0,
    h: [0, 1, 0], // up
    l: [-1, 0, 0],
    u: [0, 0, 1],
    length: def.length,
    seg: -1,
  }

  const angleRad = (def.angle * Math.PI) / 180
  const rollRad = ((def.branchRoll ?? DEFAULT_BRANCH_ROLL) * Math.PI) / 180
  const leaf = leafSpec(def)
  const spreadRad = (leaf.spread * Math.PI) / 180
  const spreadCos = Math.cos(spreadRad)
  const spreadSin = Math.sin(spreadRad)
  let generation = 0

  for (let i = 0; i < str.length; i++) {
    const ch = str[i]
    charPos[i * 3] = state.x
    charPos[i * 3 + 1] = state.y
    charPos[i * 3 + 2] = state.z
    switch (ch) {
      case 'F':
      case 'G': {
        // move forward and draw
        const end: [number, number, number] = [
          state.x + state.h[0] * state.length,
          state.y + state.h[1] * state.length,
          state.z + state.h[2] * state.length,
        ]

        segments.push({
          start: [state.x, state.y, state.z],
          end,
          thickness: def.thickness, // the pipe model fills both in once the whole tree is known
          endThickness: def.thickness,
          generation,
          src: i,
          parent: state.seg,
        })
        state.seg = segments.length - 1

        state.x = end[0]
        state.y = end[1]
        state.z = end[2]
        break
      }
      case '+':
        turn(state.h, state.l, angleRad) // yaw: about the turtle's up
        break
      case '-':
        turn(state.h, state.l, -angleRad)
        break
      case '&':
        turn(state.h, state.u, angleRad) // pitch: about its left
        break
      case '^':
        turn(state.h, state.u, -angleRad)
        break
      case '\\':
        turn(state.l, state.u, angleRad) // roll: about its heading
        break
      case '/':
        turn(state.l, state.u, -angleRad)
        break
      case '[':
        // each push copies the frame: the branch rolls and shortens without touching its parent
        stack.push({ ...state, h: [...state.h], l: [...state.l], u: [...state.u] })
        turn(state.l, state.u, rollRad)
        state.length *= def.lengthDecay
        generation++
        break
      case ']':
        if (stack.length) {
          // a shoot ends: its leaf sits on the tip, opened away from the twig towards the
          // turtle's up (which the branch roll has turned a different way at every level)
          const h = state.h
          const u = state.u
          const dx = h[0] * spreadCos + u[0] * spreadSin
          const dy = h[1] * spreadCos + u[1] * spreadSin
          const dz = h[2] * spreadCos + u[2] * spreadSin
          leaves.push({
            position: [state.x, state.y, state.z],
            direction: [dx, dy, dz],
            size: (0.12 + leafNoise(seed, leaves.length) * 0.08) * leaf.size,
            src: i,
          })
          state = stack.pop()!
          generation = Math.max(0, generation - 1)
        }
        break
      case 'X':
      case 'A':
        // non-drawing
        break
      default:
        break
    }
  }

  pipeThickness(segments, def)

  // final leaf at tip if any
  if (segments.length) {
    const last = segments[segments.length - 1]
    leaves.push({
      position: last.end,
      direction: [0, 1, 0],
      size: 0.15 * leaf.size,
      src: -1,
    })
  }

  return { segments, leaves, charPos }
}

/**
 * One plant, described once: the interpreted geometry plus what produced it. This
 * is the stable description the mesh, the morph and the exporter read, so none of
 * them re-derives (or re-rolls) anything.
 *
 * Segments are identified by index (`parent`, `generation` and `src` are on each),
 * leaf sizes come from `seed`, and `iterationsApplied` says how far the rewrite
 * actually went — the species' segment budget, not the sim's request, decides it.
 */
export interface Architecture extends Interpretation {
  /** The plant seed the leaf sizes were drawn from. */
  seed: number
  /** Iteration the caller asked for, whole and clamped to `[0, ceiling]`. */
  iterationsRequested: number
  /** Iteration actually rewritten and drawn: never past {@link architectureCap}. */
  iterationsApplied: number
  /** Symbols in the rewritten string. */
  symbols: number
  /** The segment budget this plant was held to (`def.maxSegments`). */
  segmentBudget: number
  /** True when the budget held the plant below the requested iteration. */
  simplified: boolean
}

/**
 * Interpret `def` for `seed` at `requested` iterations (clamped to `ceiling`).
 * The string is only rewritten as far as {@link architectureCap} allows — the
 * counts are known without building it — so an over-budget plant never allocates
 * the geometry it would then hide.
 */
export function buildArchitecture(
  def: LSystemDef,
  requested: number,
  ceiling: number,
  seed: number = DEFAULT_PLANT_SEED,
): Architecture {
  const stats = architectureStats(def, requested, ceiling)
  const str = generateLSystem(def.axiom, def.rules, stats.iterations)
  return {
    ...interpretLSystem(str, def, seed),
    seed,
    iterationsRequested: Math.max(0, Math.min(ceiling, Math.floor(requested))),
    iterationsApplied: stats.iterations,
    symbols: str.length,
    segmentBudget: def.maxSegments ?? DEFAULT_MAX_SEGMENTS,
    simplified: stats.simplified,
  }
}
