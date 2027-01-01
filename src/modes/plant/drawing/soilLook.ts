/** What bare soil looks like, by profile (pure): the ground's texture and the cut faces of the garden's block. */
import { lerpColor } from '../../../simulation/color'
import { SOIL_PROFILES, type SoilProfileId } from '../../../simulation/SoilField'

export interface SoilLook {
  /** Dry topsoil, and the weathering rock it turns into with depth. sRGB hex. */
  top: string
  rock: string
  /** Stones lying in it, and the share of the ground they cover. */
  stone: string
  stones: number
  /** Size of a crumb against a loam's. */
  grain: number
  /** Share of open ground that grass, and moss, take. */
  grass: number
  moss: number
}

export const SOIL_LOOK: Record<SoilProfileId, SoilLook> = {
  loam: { top: '#704d2e', rock: '#6d6058', stone: '#857462', stones: 0.03, grain: 1, grass: 0.75, moss: 0.35 },
  volcanic: { top: '#574b46', rock: '#6f6763', stone: '#35302f', stones: 0.12, grain: 0.7, grass: 0.4, moss: 0.6 },
  limestone: { top: '#856748', rock: '#b0a695', stone: '#b3a78f', stones: 0.07, grain: 1.2, grass: 0.55, moss: 0.2 },
}

/** What is left of the soil's brightness when its pores are full: water between the grains traps light. */
export const WET_SOIL = 0.42

/** How dark soil is, 0–1, with `water` (share of the pores) in it: most of the change is over by field capacity. */
export const soilWetness = (water: number): number => {
  const t = Math.min(1, Math.max(0, (water - 0.12) / 0.68))
  return t * t * (3 - 2 * t)
}

/** Dry soil `depth` metres down: dark humus lightens into the parent rock. sRGB hex. */
export function soilAt(profile: SoilProfileId, depth: number): string {
  const look = SOIL_LOOK[profile]
  return lerpColor(lerpColor(look.top, '#1c130c', 0.4), look.rock, Math.min(1, depth / (SOIL_PROFILES[profile].parentTop + 0.5)))
}

/** How far the surface dips under y = 0, metres. It never rises above: stems, litter and rings stand at 0. */
export const RELIEF = 0.06
