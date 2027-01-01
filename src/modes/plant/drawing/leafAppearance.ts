/**
 * Weather / plant-status → leaf appearance. Pure (no three.js, no store), so it
 * is unit-tested and shared by whichever leaf material is active: the classic one
 * (`leafMaterial.ts`) or the TSL node material (`tsl/leafNodeMaterial.ts`).
 *
 * The four numbers are the only thing the material knows about the simulation —
 * they are pushed into shader uniforms each frame, never into the graph, so a
 * change in weather never recompiles a pipeline.
 *
 * The second half is the leaf through the year: how far each leaf has unfolded, turned or
 * fallen, and what colour it is, from the plant's phenology and the leaf's own seeded draws.
 * That is per leaf, so it reaches both materials as an instance attribute (`PlantLayers`).
 */

import { IN_LEAF, type PhenologyState } from '../../../simulation/phenology'
import { SPECIES_PHYSIOLOGY } from '../../../simulation/physiology'
import type { SpeciesId } from '../../../simulation/species'

export interface LeafConditions {
  /** 0–1, wilting → turgid (`simStore.waterStatus`). */
  waterStatus: number
  /** 0–1, calcium nutrition from the root zone (`simStore.nutrientStatus`). */
  nutrientStatus: number
  /** PAR relative 0–1. */
  light: number
  /** Relative humidity 0–1. */
  humidity: number
  /** mm/h. */
  precipitation: number
  /** m/s. */
  wind: number
}

export interface LeafAppearance {
  /** 0 = senescent / chlorotic, 1 = fully pigmented. */
  chlorophyll: number
  /** 0 = dry, 1 = continuous water film. A *target*: see {@link relaxWetness}. */
  wetness: number
  /** Gain on transmitted (back-lit) light, 0–1. */
  translucency: number
  /** Wind flutter amplitude, 0–1. */
  flutter: number
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Rain rate at which the leaf surface is fully wet, mm/h (a steady moderate rain). */
export const RAIN_FOR_FULL_WETNESS = 4
/** Wind at which flutter saturates, m/s — matches the cap on the whole-plant sway. */
export const WIND_FOR_FULL_FLUTTER = 8

export function leafAppearance(c: LeafConditions): LeafAppearance {
  // Pigment: lost as the plant wilts and as nutrition drops. Continuous version
  // of the old hard switch to a dry-leaf colour at waterStatus < 0.35 — at that
  // threshold the leaf is now about two-fifths of the way back to green.
  const chlorophyll = clamp01(smoothstep(0.2, 0.55, c.waterStatus) * (0.6 + 0.4 * clamp01(c.nutrientStatus)))

  // Surface water: rain wets it fully; near-saturated air leaves a little dew.
  const wetness = Math.max(clamp01(c.precipitation / RAIN_FOR_FULL_WETNESS), 0.35 * smoothstep(0.85, 1, c.humidity))

  // Turgid leaves are fuller of water and pass more light than limp ones.
  const translucency = 0.35 + 0.65 * clamp01(c.waterStatus)

  return {
    chlorophyll,
    wetness,
    translucency,
    flutter: clamp01(c.wind / WIND_FOR_FULL_FLUTTER),
  }
}

/** What a leaf with no chlorophyll left is, as it dries out. sRGB hex; both materials fade towards it. */
export const SENESCENT = '#8a7a3a'

/** How a leaf is drawn from a {@link LeafAppearance}: numbers both materials read, so they stay the same leaf. */
export const LEAF_LOOK = {
  /** Lateral veins on each side of the midrib, and how far they slant towards the tip. */
  veins: 7,
  slant: 3,
  /** Linear colour of a vein, and how much of it shows over the blade. */
  vein: [0.62, 0.78, 0.4],
  veinTint: 0.32,
  veinShare: 0.8,
  /** Share of its light a soaked leaf loses, and how smooth the film makes it. */
  wetDarkening: 0.22,
  wetRoughness: 0.16,
  /**
   * Light from behind, after Barré-Brisebois & Bouchard 2011 (three's `MeshSSSNodeMaterial`). What
   * comes through is yellower than the surface: chlorophyll keeps the blue and most of the red.
   */
  through: [1.25, 1.3, 0.35],
  distortion: 0.25,
  ambient: 0.12,
  attenuation: 0.14,
  power: 3,
  scale: 8,
} as const

/** Time constants, seconds of real time: a film forms quickly and takes a while to dry. */
export const WET_TAU = 1.5
export const DRY_TAU = 20

/**
 * Move the displayed wetness towards its target. View-layer smoothing only —
 * it runs on frame time so rain visibly arrives and drains, and it is not
 * simulation state.
 */
export function relaxWetness(current: number, target: number, dt: number): number {
  const tau = target > current ? WET_TAU : DRY_TAU
  return current + (target - current) * (1 - Math.exp(-Math.max(0, dt) / tau))
}

// ---------------------------------------------------------------------------
// The leaf through the year
// ---------------------------------------------------------------------------

/** What is left of a leaf's colour once the chlorophyll goes, and how it withers. sRGB hex. */
export interface AutumnPalette {
  /** Carotenoids: there all summer, uncovered as the green goes. */
  carotenoid: string
  /** Anthocyanins: made in autumn, in some leaves more than others. */
  anthocyanin: string
  /** Share of the leaves that go red rather than yellow, 0–1. */
  red: number
  /** The dead leaf. */
  withered: string
  /** How far a leaf that has fully turned is withered (1: brown before it drops, if it drops). */
  withering: number
  /** How far a withered leaf hangs down, 0–1. */
  droop: number
}

/** Species that keep their leaves have an entry too: it is only ever read if their data says they turn. */
const EVERGREEN: AutumnPalette = { carotenoid: '#c9a93a', anthocyanin: '#a4552c', red: 0.1, withered: '#7a5a34', withering: 0.6, droop: 0.4 }

export const AUTUMN: Record<SpeciesId, AutumnPalette> = {
  oak: { carotenoid: '#cf8412', anthocyanin: '#8f2310', red: 0.5, withered: '#8a5426', withering: 0.45, droop: 0.25 },
  rose: { carotenoid: '#d19a1c', anthocyanin: '#8a1c26', red: 0.35, withered: '#7d5532', withering: 0.4, droop: 0.35 },
  sunflower: { carotenoid: '#c8a83c', anthocyanin: '#a8813a', red: 0.2, withered: '#6f5232', withering: 1, droop: 1 },
  ivy: EVERGREEN,
  fern: EVERGREEN,
  bamboo: EVERGREEN,
}

/** A leaf just out of the bud. */
const YOUNG_LEAF = '#a5cf5c'

/**
 * A plant's season as its leaves and flowers are drawn: `PhenologyState` in steps too fine to
 * see, so a view can tell from `key` that nothing changed. The same for both leaf materials,
 * the falling leaves and the GLB.
 */
export interface SeasonLook {
  /** Two looks with one key are the same look. */
  key: string
  species: SpeciesId
  /** How far the canopy has unfolded, 0–1. */
  leaf: number
  /** How far it has turned, 0–1. */
  senescence: number
  /** Fraction of the leaves that has fallen, 0–1. */
  shed: number
  /** Progress through the bloom, 0–1, or null: nothing is open. */
  bloom: number | null
  palette: AutumnPalette
}

const STEPS = 400
const quantise = (x: number) => Math.round(x * STEPS) / STEPS

export function seasonLook(species: SpeciesId, p: PhenologyState = IN_LEAF): SeasonLook {
  // an annual's seed head stays on the dead stalk; petals anywhere else are gone after the bloom
  const spent = p.flowered && (p.stage === 'senescing' || p.stage === 'dead') && SPECIES_PHYSIOLOGY[species].phenology.habit === 'annual'
  const bloom = p.stage === 'flowering' ? quantise(p.flower) : spent ? 1 : null
  const leaf = quantise(p.leaf)
  const senescence = p.leaf === 0 ? 0 : quantise(p.senescence)
  const shed = quantise(p.shed)
  return { key: `${species}:${leaf}:${senescence}:${shed}:${bloom}`, species, leaf, senescence, shed, bloom, palette: AUTUMN[species] }
}

/** True when there is nothing seasonal to draw on the leaves: all out, all green. */
export const isSummer = (look: SeasonLook) => look.leaf === 1 && look.senescence === 0 && look.shed === 0

/** Share of a plant's autumn that a single leaf takes to turn. */
const TURN_SPAN = 0.35
/** Share of the plant's leafing-out that a single leaf takes to unfold. */
const UNFOLD_SPAN = 0.45

/**
 * How far one leaf has turned, 0–1, when the plant is at `senescence`. `order` is the leaf's own
 * uniform draw: a tree turns leaf by leaf, and the first to turn are the first to fall
 * ({@link hasFallen} uses the same draw).
 */
export function leafTurn(order: number, senescence: number): number {
  return clamp01((senescence - order * (1 - TURN_SPAN)) / TURN_SPAN)
}

/** Has the leaf dropped, when `shed` of the plant's leaves have? */
export const hasFallen = (order: number, shed: number) => shed > 0 && order < shed

/** How far one leaf has unfolded, 0–1: also its size, relative to full grown. */
export function leafUnfold(order: number, leaf: number): number {
  if (leaf >= 1) return 1
  const x = clamp01((leaf - order * (1 - UNFOLD_SPAN)) / UNFOLD_SPAN)
  return x * x * (3 - 2 * x)
}

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
const parsed = new Map<string, readonly [number, number, number]>()

/** `#rrggbb` as linear RGB (what a shader mixes in). */
export function linearRgb(hex: string): readonly [number, number, number] {
  let c = parsed.get(hex)
  if (!c) {
    const n = parseInt(hex.slice(1), 16)
    c = [linear((n >> 16) / 255), linear(((n >> 8) & 255) / 255), linear((n & 255) / 255)]
    parsed.set(hex, c)
  }
  return c
}

/**
 * One leaf's pigment: linear red, green, blue and how far it covers the species' green (0 = a
 * summer leaf, drawn in the material's own colour), written to `out[o … o + 3]`.
 * `hue` and `shade` are the leaf's own draws. Allocation-free: every drawn leaf goes through it.
 */
export function writeLeafPigment(out: Float32Array, o: number, look: SeasonLook, turn: number, unfold: number, hue: number, shade: number): void {
  const { palette } = look
  if (turn > 0) {
    const yellow = linearRgb(palette.carotenoid)
    const red = linearRgb(palette.anthocyanin)
    const brown = linearRgb(palette.withered)
    // a leaf is mostly one or the other; the draw's edge leaves a few in between
    const r = palette.red <= 0 ? 0 : 1 - smoothstep(palette.red - 0.15, palette.red + 0.15, hue)
    const w = palette.withering * smoothstep(0.55, 1, turn)
    const tone = 0.75 + 0.5 * shade
    for (let k = 0; k < 3; k++) {
      const pigment = yellow[k] + (red[k] - yellow[k]) * r
      out[o + k] = (pigment + (brown[k] - pigment) * w) * tone
    }
    out[o + 3] = smoothstep(0, 0.6, turn)
  } else {
    const young = linearRgb(YOUNG_LEAF)
    for (let k = 0; k < 3; k++) out[o + k] = young[k]
    out[o + 3] = 0.75 * (1 - unfold)
  }
}
