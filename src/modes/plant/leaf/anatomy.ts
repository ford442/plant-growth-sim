/**
 * What a leaf looks like cut across, and its underside seen face-on (pure; micrometres).
 *
 * A drawing, not a simulation: which cells there are and how big. What moves (how far the stomata
 * are open, how full the cells are) comes from `reading.ts`. Sizes are typical ones for the kind of
 * plant, rounded; the layout is seeded, so a species always shows the same leaf.
 */
import { hash01 } from '../../../simulation/LSystem'
import type { SpeciesId } from '../../../simulation/species'

export interface LeafAnatomy {
  /** Blade thickness, µm. */
  thickness: number
  /** Rows of palisade cells under the upper skin; shade plants and grasses have none. */
  palisadeRows: number
  /** Length of a stoma, µm, and stomata per mm² of the underside. */
  stomaLength: number
  stomaDensity: number
  /** Grasses have dumbbell-shaped guard cells, in rows; others kidney-shaped ones, any way round. */
  grass: boolean
}

export const LEAF_ANATOMY: Record<SpeciesId, LeafAnatomy> = {
  sunflower: { thickness: 210, palisadeRows: 2, stomaLength: 28, stomaDensity: 170, grass: false },
  oak: { thickness: 170, palisadeRows: 2, stomaLength: 25, stomaDensity: 400, grass: false },
  rose: { thickness: 160, palisadeRows: 1, stomaLength: 28, stomaDensity: 140, grass: false },
  fern: { thickness: 130, palisadeRows: 0, stomaLength: 42, stomaDensity: 60, grass: false },
  bamboo: { thickness: 120, palisadeRows: 0, stomaLength: 22, stomaDensity: 380, grass: true },
  ivy: { thickness: 220, palisadeRows: 2, stomaLength: 28, stomaDensity: 180, grass: false },
}

/** Width of the leaf the section shows, µm. */
export const SECTION_WIDTH = 360
/** Air drawn above and below the blade, µm. */
export const AIR_ABOVE = 22
export const AIR_BELOW = 52
/** Height of the picture: the thickest blade and its air. */
export const SECTION_HEIGHT = Math.max(...Object.values(LEAF_ANATOMY).map((a) => a.thickness)) + AIR_ABOVE + AIR_BELOW
/** Radius of the patch of underside, µm. */
export const PATCH_RADIUS = 65

export type LeafCellKind = 'epidermis' | 'palisade' | 'spongy' | 'sheath' | 'xylem' | 'phloem'

export interface LeafCell {
  kind: LeafCellKind
  /** Centre and size, µm; y = 0 is the lower face of the blade, up is the upper face. */
  x: number
  y: number
  w: number
  h: number
  /** Drawn as an ellipse rather than a box. */
  round: boolean
  /** Fixed 0–1 draw, for shade. */
  tone: number
}

/** A chloroplast or two in a green cell. */
export interface Plastid {
  x: number
  y: number
  size: number
}

export interface LeafSectionLayout {
  thickness: number
  cells: LeafCell[]
  plastids: Plastid[]
  /** Where the stomata are along the lower skin. */
  stomata: number[]
  /** Width of one guard cell in section, and of the opening in the skin that holds the pair, µm. */
  guardWidth: number
  /** Height of the lower skin, µm. */
  skin: number
  vein: { x: number; y: number; r: number }
}

const EPIDERMIS_HEIGHT = 15
const VEIN_X = 88
const VEIN_R = 33
/** Radius of the air chamber over a stoma, µm. */
const CHAMBER = 19

/** A drawing's draws: one stream per species, in the order they are asked for. */
function stream(seed: number) {
  let n = 0
  return () => hash01((Math.imul(seed + 1, 0x9e3779b1) + Math.imul(++n, 0x5bd1e995)) | 0)
}

export function leafSection(species: SpeciesId): LeafSectionLayout {
  const a = LEAF_ANATOMY[species]
  const rnd = stream(species.length * 31 + species.charCodeAt(0))
  const half = SECTION_WIDTH / 2
  const cells: LeafCell[] = []
  const plastids: Plastid[] = []
  const guardWidth = 0.34 * a.stomaLength

  // stomata at the spacing their density gives, none under the vein
  const spacing = Math.max(52, Math.min(150, 1000 / Math.sqrt(a.stomaDensity)))
  const stomata: number[] = []
  for (let x = -half + spacing * 0.55; x < half - 20; x += spacing) {
    const at = x + (rnd() - 0.5) * spacing * 0.25
    if (Math.abs(at - VEIN_X) > VEIN_R) stomata.push(at)
  }

  const slot = guardWidth + poreWidth(1, a) / 2 + 1
  const skin = (y: number, gaps: number[]) => {
    let x = -half
    while (x < half) {
      const gap = gaps.find((g) => x >= g - slot - 0.01 && x < g + slot)
      if (gap !== undefined) {
        x = gap + slot
        continue
      }
      const next = Math.min(half, ...gaps.map((g) => g - slot).filter((g) => g > x + 0.01))
      let w = Math.min(next - x, 20 + 14 * rnd())
      if (next - x - w < 9) w = next - x // no slivers
      cells.push({ kind: 'epidermis', x: x + w / 2, y, w, h: EPIDERMIS_HEIGHT, round: false, tone: rnd() })
      x += w
    }
  }
  skin(EPIDERMIS_HEIGHT / 2, stomata)
  skin(a.thickness - EPIDERMIS_HEIGHT / 2, [])

  const top = a.thickness - EPIDERMIS_HEIGHT
  const vein = { x: VEIN_X, y: a.palisadeRows > 0 ? 0.42 * a.thickness : a.thickness / 2, r: Math.min(VEIN_R, a.thickness * 0.27) }
  const inVein = (x: number, y: number, r: number) => Math.hypot(x - vein.x, y - vein.y) < vein.r + r

  // palisade: tall cells packed under the light, chloroplasts along their walls
  const mesophyll = top - EPIDERMIS_HEIGHT
  const palisade = a.palisadeRows > 0 ? (mesophyll * (a.palisadeRows > 1 ? 0.55 : 0.42)) / a.palisadeRows : 0
  for (let row = 0; row < a.palisadeRows; row++) {
    const y = top - palisade * (row + 0.5)
    for (let x = -half; x < half - 4; ) {
      const w = Math.min(half - x, 10 + 4 * rnd())
      const cx = x + w / 2
      const roofline = y + palisade / 2
      // a cell over the vein is only as long as the room above it
      const over = Math.abs(cx - vein.x) < vein.r ? vein.y + Math.sqrt(vein.r ** 2 - (cx - vein.x) ** 2) + 1 : 0
      const h = Math.min(palisade * (0.9 + 0.08 * rnd()), roofline - over)
      const tone = rnd()
      if (h > 9) {
        const cy = roofline - h / 2
        cells.push({ kind: 'palisade', x: cx, y: cy, w: w - 0.6, h, round: false, tone })
        const n = Math.max(2, Math.round((7 * h) / palisade))
        for (let k = 0; k < n; k++) plastids.push({ x: cx + (k % 2 ? 1 : -1) * w * 0.25, y: cy + h * ((k + 0.5) / n - 0.5) * 0.86, size: 3.6 + tone })
      }
      x += w
    }
  }

  // spongy: loose round cells with air between, and a chamber over every stoma
  const roof = top - palisade * a.palisadeRows
  const size = Math.min(23, (roof - EPIDERMIS_HEIGHT) / 3)
  const rows = Math.floor((roof - EPIDERMIS_HEIGHT) / (size * 0.95))
  for (let row = 0; row < rows; row++) {
    const y = EPIDERMIS_HEIGHT + ((row + 0.5) / rows) * (roof - EPIDERMIS_HEIGHT)
    for (let x = -half + size * (row % 2 ? 0.95 : 0.45); x < half - size * 0.4; x += size * 1.08) {
      const d = size * (0.78 + 0.3 * rnd())
      const drift = x + (rnd() - 0.5) * size * 0.3
      const cy = y + (rnd() - 0.5) * size * 0.16
      const keep = rnd() // drawn for every place, so a gap does not reshuffle the rest
      const tone = rnd()
      const w = d * (0.95 + 0.25 * tone)
      const cx = Math.max(-half + w / 2, Math.min(half - w / 2, drift))
      if (inVein(cx, cy, d / 2) || keep < 0.12) continue
      if (stomata.some((s) => Math.hypot(cx - s, cy - EPIDERMIS_HEIGHT) < CHAMBER + d * 0.35)) continue
      cells.push({ kind: 'spongy', x: cx, y: cy, w, h: d, round: true, tone })
      for (let k = 0; k < 5; k++) {
        const angle = (k / 5) * 2 * Math.PI + tone * 6
        plastids.push({ x: cx + Math.cos(angle) * d * 0.32, y: cy + Math.sin(angle) * d * 0.3, size: 3.4 + tone })
      }
    }
  }

  // the vein: a sheath, wood on the side of the light, phloem below it
  const ring = Math.round((2 * Math.PI * vein.r * 0.86) / 13)
  for (let k = 0; k < ring; k++) {
    const angle = (k / ring) * 2 * Math.PI
    const d = vein.r * 0.36
    cells.push({ kind: 'sheath', x: vein.x + Math.cos(angle) * vein.r * 0.84, y: vein.y + Math.sin(angle) * vein.r * 0.84, w: d, h: d, round: true, tone: rnd() })
  }
  for (const [x, y, d] of [[-0.3, 0.3, 0.36], [0.08, 0.38, 0.4], [0.42, 0.26, 0.32], [-0.1, 0.04, 0.3], [0.24, 0.02, 0.3]]) {
    cells.push({ kind: 'xylem', x: vein.x + x * vein.r, y: vein.y + y * vein.r, w: d * vein.r, h: d * vein.r, round: true, tone: rnd() })
  }
  for (let k = 0; k < 9; k++) {
    const x = ((k % 5) - 2 + (k > 4 ? 0.5 : 0)) * 0.21
    cells.push({ kind: 'phloem', x: vein.x + x * vein.r, y: vein.y - (k > 4 ? 0.48 : 0.28) * vein.r, w: 0.19 * vein.r, h: 0.19 * vein.r, round: true, tone: rnd() })
  }

  return { thickness: a.thickness, cells, plastids, stomata, guardWidth, skin: EPIDERMIS_HEIGHT, vein }
}

/** How far the pore gapes at an aperture of 0–1, µm: a third of its length for a kidney-shaped pair, a slit in grasses. */
export function poreWidth(aperture: number, a: Pick<LeafAnatomy, 'stomaLength' | 'grass'>): number {
  return a.stomaLength * (a.grass ? 0.2 : 0.3) * Math.max(0, Math.min(1, aperture))
}

export interface PatchStoma {
  x: number
  y: number
  /** Turn of its long axis from upright, radians. */
  angle: number
}

/** The stomata of the patch of underside, µm from its centre, at the species' density: the first is near the middle. */
export function leafPatch(species: SpeciesId): PatchStoma[] {
  const a = LEAF_ANATOMY[species]
  const rnd = stream(species.length * 17 + species.charCodeAt(1))
  const area = Math.PI * (PATCH_RADIUS / 1000) ** 2
  const want = Math.max(1, Math.round(a.stomaDensity * area))
  const out: PatchStoma[] = []
  const reach = PATCH_RADIUS - a.stomaLength * 0.62
  // one cell at least between two stomata: relax the spacing until they all fit
  let apart = Math.min(2 * reach, 900 / Math.sqrt(a.stomaDensity))
  for (let tries = 0; out.length < want && tries < 4000; tries++) {
    if (tries % 200 === 199) apart *= 0.92
    const first = out.length === 0
    const r = first ? 0.12 * reach : reach * Math.sqrt(rnd())
    const theta = 2 * Math.PI * rnd()
    // grass stomata sit in rows along the blade
    const rowed = a.grass ? Math.round((r * Math.cos(theta)) / 24) * 24 : r * Math.cos(theta)
    const s = { x: rowed, y: r * Math.sin(theta), angle: a.grass ? 0 : Math.PI * rnd() }
    if (Math.hypot(s.x, s.y) <= reach && out.every((o) => Math.hypot(o.x - s.x, o.y - s.y) >= apart)) out.push(s)
  }
  return out
}
