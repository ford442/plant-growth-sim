import { lerpColor, smoothstep } from '../../../simulation/color'
import type { LSystemDef } from '../../../simulation/LSystem'
import type { PhenologyState } from '../../../simulation/phenology'

/**
 * The colours a plant is drawn in on the classic (non-TSL) materials. One rule,
 * shared by the single-plant view, the bed and the GLB export, so the file a user
 * downloads is the colour they were looking at.
 *
 * Pure: it knows the species' colours and one number from the simulation.
 */

/** Below this `waterStatus` the plant is drawn wilted (dry stem, straw-coloured leaf). */
export const WILT = 0.35

/** PBR parameters of the standard branch / leaf materials (colour comes from {@link plantColors}). */
export const STEM_PBR = { roughness: 0.9, metalness: 0 } as const
export const LEAF_PBR = { roughness: 0.7, metalness: 0.05 } as const

export const DRY_STEM = '#6b4a2a'
export const DRY_LEAF = '#8a7a3a'
/** Leaf colour for a species preset that does not set one. */
export const DEFAULT_LEAF_COLOR = '#3d8b3d'

/**
 * How woody a branch is by its girth (radius ÷ twig radius): all twig up to the first value,
 * all bark from the second. Both bark materials and the GLB read it.
 */
export const WOOD_GIRTH = [1.6, 5] as const

export function woodiness(girth: number): number {
  return smoothstep(WOOD_GIRTH[0], WOOD_GIRTH[1], girth)
}

export interface PlantColors {
  stem: string
  /** Young twigs, still green: the leaf colour part way to the stem's. The bark ramps from this to `stem` with girth. */
  twig: string
  /** Leaf colour for the standard material: the species' own, or straw when wilting. */
  leaf: string
  /** The species' own leaf colour whatever the water status (the TSL leaf tints itself continuously, so it wants this). */
  healthyLeaf: string
}

/** What the season does to the wood: green twigs, the ripe brown ones of a bare tree, or a dead stalk. */
export type WoodState = 'green' | 'bare' | 'dead'

export function woodState(p: PhenologyState | undefined): WoodState {
  if (!p) return 'green'
  if (p.stage === 'dead') return 'dead'
  // the year's shoots have ripened by the time half the leaves are down, and green up with the next ones
  return p.stage === 'dormant' || p.shed > 0.5 || (p.stage === 'budbreak' && p.leaf < 0.5) ? 'bare' : 'green'
}

export function plantColors(def: Pick<LSystemDef, 'color' | 'leafColor'>, waterStatus: number, wood: WoodState = 'green'): PlantColors {
  const dry = waterStatus < WILT || wood === 'dead'
  const healthyLeaf = def.leafColor ?? DEFAULT_LEAF_COLOR
  return {
    stem: dry ? DRY_STEM : def.color,
    twig: dry ? DRY_STEM : lerpColor(healthyLeaf, def.color, wood === 'bare' ? 0.88 : 0.35),
    leaf: dry ? DRY_LEAF : healthyLeaf,
    healthyLeaf,
  }
}
