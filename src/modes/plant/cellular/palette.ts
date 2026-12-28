import * as THREE from 'three'
import type { LayoutKind } from '../../../simulation/TissueGrowth'
import type { LeafCellKind } from '../leaf/anatomy'
import { useDisplayStore } from '../../../stores/displayStore'
import { m } from '../../../i18n'

/**
 * Colour language of the cellular and leaf views. The same hues carry meaning in the 3D
 * cell lens, the painted stem disc, the labels and the sidebar legend:
 * warm browns are wood (xylem), blue is water in a vessel, teal is the dividing
 * cambium, yellow-green is phloem, and the outer greens are cortex / skin. In a leaf the skin is
 * pale and clear, the working cells green with chloroplasts, and carbon dioxide is orange.
 */
const STANDARD = {
  background: '#070d09',

  pith: '#efe6c8',
  pithWall: '#b9ad86',
  primaryXylem: '#9b7b45',
  primaryXylemLumen: '#2d4658',

  xylemYoungWall: '#d8e7a8',
  fibreWall: '#a8692f',
  fibreLumen: '#22150b',
  vesselWall: '#d7a65f',
  water: '#4aa0e6',
  air: '#dfe7ec',
  cytoplasm: '#a9d98f',
  wilted: '#bfa24f',
  earlywood: '#e9cf98',
  latewood: '#7d4d22',

  cambiumWall: '#1f8f86',
  cambiumLumen: '#a6f7ea',
  nucleusG1: '#0e4b56',
  nucleusS: '#1d7a8c',
  nucleusG2: '#2f9fb8',
  chromosome: '#ffd75e',
  cellPlate: '#f4fffc',

  phloemWall: '#5f9440',
  sieveLumen: '#e6f7c4',
  companionLumen: '#9ad06a',
  phloemNucleus: '#2b5a2a',

  cortexWall: '#5a8f45',
  cortexLumen: '#bfe0a0',
  epidermisWall: '#2a6a33',
  epidermisLumen: '#7eb86e',

  leafSkinWall: '#8fae8a',
  leafSkin: '#d5e6cf',
  cuticle: '#f3f0c0',
  palisadeWall: '#3f7a3a',
  palisade: '#a5d18a',
  spongyWall: '#5d8f55',
  spongy: '#c4dfae',
  sheathWall: '#8d7f58',
  sheath: '#d9cfa6',
  chloroplast: '#2f8a34',
  guardWall: '#1f5b33',
  guard: '#7fd07a',
  pore: '#04110c',
  yellowing: '#d6b23c',
  vapour: '#d7f1ff',
  carbon: '#ff9d4d',

  boundary: '#f6edd0',
  bark: '#3b2a1b',
} as const

type Colour = keyof typeof STANDARD

/**
 * Colour-safe tissue colours: the seven in the legend stay ΔE ≥ 25 apart under protan, deutan and
 * tritan vision (`a11y/palettes.test.ts`), and their walls and lumens follow.
 */
export const SAFE_HEX: Partial<Record<Colour, string>> = {
  pith: '#fbfbe8',
  pithWall: '#c9c9a8',
  primaryXylem: '#4a390e',
  fibreWall: '#ae6914',
  vesselWall: '#e0a33c',
  earlywood: '#f2d08a',
  latewood: '#6e3f08',
  cambiumWall: '#1b7fa3',
  cambiumLumen: '#4ed9f8',
  phloemWall: '#a88a0c',
  sieveLumen: '#fbeeb0',
  companionLumen: '#f0c615',
  cortexWall: '#5f8a50',
  cortexLumen: '#8cba79',
  epidermisWall: '#0d3130',
  epidermisLumen: '#165453',
  leafSkinWall: '#9a9a92',
  leafSkin: '#ecebe2',
  palisadeWall: '#0c4a55',
  palisade: '#2f8fa0',
  spongyWall: '#5f8a94',
  spongy: '#94c6d2',
  sheathWall: '#6e5a1e',
  sheath: '#c9a94a',
  chloroplast: '#0b3f3a',
  guardWall: '#3d2a00',
  guard: '#f0c615',
  carbon: '#ff8a1f',
}

/** The colours in use. Changed in place by the colour-safe switch, so read them when drawing. */
export const HEX: Record<Colour, string> = { ...STANDARD }

const c = (hex: string) => new THREE.Color(hex)

/** THREE colours for the instanced lens (built once). */
export const COLOR = {
  background: c(HEX.background),
  pith: c(HEX.pith),
  pithWall: c(HEX.pithWall),
  primaryXylem: c(HEX.primaryXylem),
  primaryXylemLumen: c(HEX.primaryXylemLumen),
  xylemYoungWall: c(HEX.xylemYoungWall),
  fibreWall: c(HEX.fibreWall),
  fibreLumen: c(HEX.fibreLumen),
  vesselWall: c(HEX.vesselWall),
  water: c(HEX.water),
  air: c(HEX.air),
  cytoplasm: c(HEX.cytoplasm),
  wilted: c(HEX.wilted),
  cambiumWall: c(HEX.cambiumWall),
  cambiumLumen: c(HEX.cambiumLumen),
  nucleusG1: c(HEX.nucleusG1),
  nucleusS: c(HEX.nucleusS),
  nucleusG2: c(HEX.nucleusG2),
  chromosome: c(HEX.chromosome),
  cellPlate: c(HEX.cellPlate),
  phloemWall: c(HEX.phloemWall),
  sieveLumen: c(HEX.sieveLumen),
  companionLumen: c(HEX.companionLumen),
  phloemNucleus: c(HEX.phloemNucleus),
  cortexWall: c(HEX.cortexWall),
  cortexLumen: c(HEX.cortexLumen),
  epidermisWall: c(HEX.epidermisWall),
  epidermisLumen: c(HEX.epidermisLumen),
  leafSkinWall: c(HEX.leafSkinWall),
  leafSkin: c(HEX.leafSkin),
  cuticle: c(HEX.cuticle),
  palisadeWall: c(HEX.palisadeWall),
  palisade: c(HEX.palisade),
  spongyWall: c(HEX.spongyWall),
  spongy: c(HEX.spongy),
  sheathWall: c(HEX.sheathWall),
  sheath: c(HEX.sheath),
  chloroplast: c(HEX.chloroplast),
  guardWall: c(HEX.guardWall),
  guard: c(HEX.guard),
  pore: c(HEX.pore),
  yellowing: c(HEX.yellowing),
  vapour: c(HEX.vapour),
  carbon: c(HEX.carbon),
  boundary: c(HEX.boundary),
} as const

/** One row per tissue in the ruler under the lens and in the sidebar legend. */
export interface TissueInfo {
  label: string
  color: string
  /** What the tissue does, in a few words. */
  role: string
}

export const TISSUE_INFO: Record<LayoutKind, TissueInfo> = {
  pith: { label: m.tissue.kind.pith.label, get color() {
    return HEX.pith
  }, role: m.tissue.kind.pith.role },
  primaryXylem: { label: m.tissue.kind.primaryXylem.label, get color() {
    return HEX.primaryXylem
  }, role: m.tissue.kind.primaryXylem.role },
  xylem: { label: m.tissue.kind.xylem.label, get color() {
    return HEX.fibreWall
  }, role: m.tissue.kind.xylem.role },
  cambium: { label: m.tissue.kind.cambium.label, get color() {
    return HEX.cambiumLumen
  }, role: m.tissue.kind.cambium.role },
  phloem: { label: m.tissue.kind.phloem.label, get color() {
    return HEX.companionLumen
  }, role: m.tissue.kind.phloem.role },
  cortex: { label: m.tissue.kind.cortex.label, get color() {
    return HEX.cortexLumen
  }, role: m.tissue.kind.cortex.role },
  epidermis: { label: m.tissue.kind.epidermis.label, get color() {
    return HEX.epidermisLumen
  }, role: m.tissue.kind.epidermis.role },
}

/** The leaf's tissues: legend, labels and section share these. */
export const LEAF_COLOUR = {
  epidermis: 'leafSkin',
  stomata: 'guard',
  palisade: 'palisade',
  spongy: 'spongy',
  sheath: 'sheath',
  xylem: 'water',
  phloem: 'companionLumen',
} as const satisfies Record<LeafCellKind | 'stomata', Colour>

function applyPalette(safe: boolean): void {
  Object.assign(HEX, STANDARD, safe ? SAFE_HEX : {})
  for (const key of Object.keys(COLOR) as (keyof typeof COLOR)[]) COLOR[key].set(HEX[key])
}

applyPalette(useDisplayStore.getState().colourSafe)
useDisplayStore.subscribe((s) => applyPalette(s.colourSafe))

/** Colour mixing without allocation: out = a + (b - a) * t. */
export function mixColor(out: THREE.Color, a: THREE.Color, b: THREE.Color, t: number): THREE.Color {
  out.r = a.r + (b.r - a.r) * t
  out.g = a.g + (b.g - a.g) * t
  out.b = a.b + (b.b - a.b) * t
  return out
}
