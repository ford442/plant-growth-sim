/**
 * Grading a fitted stone (pure): what the growth history became.
 *
 *  - clarity  the crystal's growth zones are nested shells; the ones that grew fast trapped
 *             inclusions. The share of the *cut's* volume in each shell is measured exactly (by
 *             clipping), so a cut that stays out of a fast-grown rim grades better.
 *  - colour   the body colour of those same shells, through the pleochroic tint for the way the
 *             table looks at the c-axis, over the light's path in a stone this deep.
 *  - cut      light return against the same design at its standard proportions in this material.
 *
 * The words are those a grading report uses, but the thresholds are this simulator's own: they are
 * tuned so a carefully grown stone and a rushed one land where they should, not calibrated
 * against a laboratory.
 */
import { specimenPolyhedron, type CrystalState } from '../CrystalGrowth'
import { clipPolyhedron, dot, polyhedronVolume, type HalfSpace, type Polyhedron } from '../CrystalHabit'
import { chroma, gemAppearance, trapping, type GemAppearance } from '../GemOptics'
import type { GemstoneDef, GeologyState } from '../GemstonePresets'
import { clamp01, lerpColor, smoothstep } from '../color'
import { CUT_DESIGNS, cutPolyhedron, type CutId, type CutParams } from './cuts'
import type { CutFit } from './fit'
import { lightReturn, type LightReturn } from './lightReturn'

/**
 * Volume (mm³) of each growth zone inside `piece` (crystal frame). A zone is what was laid down
 * between its start and the next one's; whatever later dissolved is gone from it.
 */
export function zoneVolumes(def: GemstoneDef, crystal: Pick<CrystalState, 'zones' | 'h'>, piece: Polyhedron): number[] {
  const { zones, h } = crystal
  const size = Math.max(...h)
  // the surface each zone started from, as far as it survives: no later surface was smaller
  const surfaces: number[][] = []
  let least = h
  for (let i = zones.length - 1; i > 0; i--) {
    least = least.map((d, f) => Math.min(d, zones[i].h[f]))
    surfaces[i] = least
  }
  const total = polyhedronVolume(piece)
  const inside = (i: number): number => {
    if (i === 0) return 0 // the seed counts as the first zone
    if (i === zones.length) return total
    const faces: HalfSpace[] = specimenPolyhedron(def, surfaces[i]).faces.map((f) => ({ normal: f.normal, d: dot(f.normal, f.verts[0]), family: f.family }))
    return polyhedronVolume(clipPolyhedron(piece, faces, size))
  }
  const cumulative = Array.from({ length: zones.length + 1 }, (_, i) => inside(i))
  return zones.map((_, i) => Math.max(0, cumulative[i + 1] - cumulative[i]))
}

// ---------------------------------------------------------------------------
// Clarity
// ---------------------------------------------------------------------------

export const CLARITY_GRADES = ['IF', 'VVS', 'VS', 'SI', 'I1', 'I2', 'I3'] as const
export type ClarityGrade = (typeof CLARITY_GRADES)[number]
/** Upper edge of each grade but the last on the 0–1 inclusion index. */
const CLARITY_EDGES = [0.07, 0.13, 0.25, 0.4, 0.6, 0.8]

export interface Clarity {
  grade: ClarityGrade
  /** 0 flawless – 1 opaque with inclusions. */
  index: number
  /** Share of the stone that grew fast enough to trap inclusions, 0–1. */
  trapped: number
  /** The growth zone that costs it most, and that zone's share of the stone. */
  worstZone: { index: number; share: number } | null
}

function gradeClarity(def: GemstoneDef, crystal: CrystalState, volumes: readonly number[]): Clarity {
  const total = volumes.reduce((a, b) => a + b, 0) || 1
  let trapped = 0
  let worstZone: Clarity['worstZone'] = null
  let worst = 0
  volumes.forEach((v, index) => {
    const share = v / total
    const cost = share * trapping(crystal.zones[index].saturation)
    trapped += cost
    if (cost > worst) {
      worst = cost
      worstZone = { index, share }
    }
  })
  // mostly how it was grown; partly what the species never quite escapes (an emerald's garden)
  const index = clamp01(0.8 * trapped + 0.2 * def.look.inclusions.density)
  const step = CLARITY_EDGES.findIndex((edge) => index <= edge)
  return { grade: CLARITY_GRADES[step < 0 ? CLARITY_GRADES.length - 1 : step], index, trapped, worstZone }
}

// ---------------------------------------------------------------------------
// Colour
// ---------------------------------------------------------------------------

export interface ColourGrade {
  /** "G", "Fancy intense", "Vivid"… */
  grade: string
  /** What the stone looks like through its table (hex). */
  faceUp: string
  /** 0 grey – 1 fully saturated. */
  saturation: number
  /** 0 white – 1 black. */
  tone: number
  /** 0–1 overall: what `bestOrientation` weighs against yield. */
  score: number
}

/** Stones whose best colour is none. */
const PRIZED_COLOURLESS = new Set(['diamond', 'quartz'])
const D_TO_Z = 'DEFGHIJKLMNOPQRSTUVWXYZ'
/** Saturation at which a diamond stops being off-white and starts being yellow. */
const FANCY = 0.3

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

/** The colour light has after `lengths` attenuation lengths of material of this colour (Beer–Lambert). */
export function throughMaterial(color: string, lengths: number): string {
  // decoding to linear light, taking the power and encoding again is the same power on the encoded value
  return '#' + channels(color).map((c) => Math.round(255 * Math.pow(c, lengths)).toString(16).padStart(2, '0')).join('')
}

/** The body colour seen by light travelling at `angleToC` degrees to the c-axis. */
export function pleochroicColor(a: Pick<GemAppearance, 'alongC' | 'acrossC'>, angleToC: number): string {
  const c = Math.cos((angleToC * Math.PI) / 180)
  return lerpColor(a.acrossC, a.alongC, c * c)
}

export function gradeColour(def: GemstoneDef, a: GemAppearance, fit: Pick<CutFit, 'tableToC'>, depthMm: number): ColourGrade {
  // light goes down through the stone and back up
  const faceUp = throughMaterial(pleochroicColor(a, 90 - fit.tableToC), (2 * depthMm) / Math.max(a.attenuationMm, 1e-6))
  const [r, g, b] = channels(faceUp)
  const saturation = chroma(faceUp)
  const tone = 1 - (0.2126 * r + 0.7152 * g + 0.0722 * b)
  // rich, but not so deep that the stone goes black
  const rich = saturation * (1 - smoothstep(0.8, 1, tone) * 0.8)
  const prized = PRIZED_COLOURLESS.has(def.id)
  const score = clamp01(prized ? Math.max(1 - saturation / FANCY, rich) : rich)

  let grade: string
  if (def.id === 'diamond') {
    const letter = D_TO_Z[Math.min(D_TO_Z.length - 1, Math.floor((saturation / FANCY) * D_TO_Z.length))]
    grade = saturation < FANCY ? letter : saturation < 0.45 ? 'Fancy light' : saturation < 0.65 ? 'Fancy' : saturation < 0.8 ? 'Fancy intense' : 'Fancy vivid'
  } else if (saturation < 0.06) grade = 'Colourless'
  else if (tone > 0.9) grade = 'Very dark'
  else grade = saturation < 0.2 ? 'Very light' : saturation < 0.4 ? 'Light' : saturation < 0.6 ? 'Medium' : saturation < 0.8 ? 'Strong' : 'Vivid'
  return { grade, faceUp, saturation, tone, score }
}

// ---------------------------------------------------------------------------
// Star
// ---------------------------------------------------------------------------

/**
 * Asterism, 0–1: rutile silk lies in three directions in the basal plane, so a dome over an
 * upright c-axis gathers the light off it into a six-rayed star. It slides off the dome as the
 * base tilts.
 */
export function starStrength(def: GemstoneDef, cut: CutId, inclusions: number, tableToC: number): number {
  if (def.look.inclusions.kind !== 'silk' || CUT_DESIGNS[cut].style !== 'cabochon') return 0
  return clamp01(inclusions / def.look.inclusions.density) * smoothstep(45, 80, tableToC)
}

// ---------------------------------------------------------------------------
// Cut
// ---------------------------------------------------------------------------

export const CUT_GRADES = ['Excellent', 'Very good', 'Good', 'Fair', 'Poor'] as const
export type CutGrade = (typeof CUT_GRADES)[number]
const CUT_EDGES = [0.95, 0.88, 0.78, 0.65]

const standardLight = new Map<string, LightReturn>()
/** Light return of a design at its own standard proportions, in this material. */
function standardReturn(def: GemstoneDef, cut: CutId): LightReturn {
  const key = `${def.id}:${cut}`
  let r = standardLight.get(key)
  if (!r) standardLight.set(key, (r = lightReturn(cutPolyhedron(cut, CUT_DESIGNS[cut].defaults), def.optics)))
  return r
}

export interface CutQuality {
  /** `null` for a domed stone, which is not cut for brilliance. */
  grade: CutGrade | null
  /** Brightness and fire against the standard proportions; 1 = as good. */
  ratio: number
  light: LightReturn | null
}

/** Depends on the design, its proportions and the material only, never on the crystal. */
export function gradeCut(def: GemstoneDef, cut: CutId, params: CutParams, poly: Polyhedron = cutPolyhedron(cut, params)): CutQuality {
  if (CUT_DESIGNS[cut].style === 'cabochon') return { grade: null, ratio: 1, light: null }
  const light = lightReturn(poly, def.optics)
  const standard = standardReturn(def, cut)
  const share = (a: number, b: number) => (b > 0 ? Math.min(1.1, a / b) : 1)
  const ratio = 0.8 * share(light.brightness, standard.brightness) + 0.2 * share(light.fire, standard.fire)
  const step = CUT_EDGES.findIndex((edge) => ratio >= edge)
  return { grade: CUT_GRADES[step < 0 ? CUT_GRADES.length - 1 : step], ratio, light }
}

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

export interface StoneGrade {
  carats: number
  /** Finished size in mm: along the outline, across it, table to culet. */
  length: number
  width: number
  depth: number
  clarity: Clarity
  colour: ColourGrade
  star: number
  /** mm³ of each growth zone in the stone (`zoneVolumes`). */
  zones: number[]
  /** How the stone looks: the crystal's appearance, but of the material inside the cut only. */
  appearance: GemAppearance
}

/** Height of a stone in its design frame (units of half its width). */
export function designDepth(poly: Polyhedron): number {
  let low = Infinity
  let high = -Infinity
  for (const f of poly.faces) {
    for (const v of f.verts) {
      low = Math.min(low, v[1])
      high = Math.max(high, v[1])
    }
  }
  return high - low
}

/** Grade a fitted stone: `poly` in its design frame, `placed` the same stone in the crystal (`placeCut`). */
export function gradeStone(
  def: GemstoneDef,
  crystal: CrystalState,
  env: GeologyState,
  cut: CutId,
  fit: CutFit,
  poly: Polyhedron,
  placed: Polyhedron,
): StoneGrade {
  const volumes = zoneVolumes(def, crystal, placed)
  const appearance = gemAppearance(def, crystal, env, volumes)
  const depth = designDepth(poly) * fit.scale
  return {
    carats: (fit.volume / 1000) * def.optics.density * 5,
    length: 2 * fit.scale * CUT_DESIGNS[cut].lengthRatio,
    width: 2 * fit.scale,
    depth,
    clarity: gradeClarity(def, crystal, volumes),
    colour: gradeColour(def, appearance, fit, depth),
    star: starStrength(def, cut, appearance.inclusions, fit.tableToC),
    zones: volumes,
    appearance,
  }
}

/**
 * What an orientation is worth before it is graded, 0–1: its colour through the table and, for a
 * silky dome, its star. `appearance` is the whole crystal's, so the search need not clip zones.
 */
export function orientationWorth(def: GemstoneDef, cut: CutId, appearance: GemAppearance, poly: Polyhedron) {
  const depth = designDepth(poly)
  const silky = def.look.inclusions.kind === 'silk' && CUT_DESIGNS[cut].style === 'cabochon'
  return (fit: CutFit): number => {
    const colour = 0.1 + 0.9 * gradeColour(def, appearance, fit, depth * fit.scale).score
    return silky ? colour * (0.25 + 0.75 * starStrength(def, cut, appearance.inclusions, fit.tableToC)) : colour
  }
}
