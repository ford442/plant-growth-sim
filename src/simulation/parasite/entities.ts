/**
 * Making the things the parasite world holds, and the few helpers every step and
 * passage shares. Everything that draws random numbers draws them from the `Rng`
 * it is handed, in the order written here.
 */

import { nextFloat, nextRange, normalizeV, type Rng, type Vec3 } from './math'
import type { AgentStage } from './stages'
import { createBfdState } from './bfdSwitch'
import { createGlideState } from './glideosome'
import type { NicheId } from './hostImmunity'
import { CELL_RADIUS, TISSUE_RADIUS, type Agent, type HostCell, type ParasiteWorld, type Tally } from './model'

export function emptyTally(): Tally {
  return {
    extracellular: 0,
    overflow: 0,
    intracellular: 0,
    bradyzoitesInCysts: 0,
    cysts: 0,
    matureCysts: 0,
    cystsByNiche: { skeletalMuscle: 0, cardiacMuscle: 0, retina: 0, cnsCortex: 0, cnsAmygdala: 0 },
    cellsLysed: 0,
    lyticCycles: 0,
    conversions: 0,
    reactivations: 0,
    failedInvasions: 0,
    clearances: 0,
    sporulatedOocysts: 0,
    oocystsShed: 0,
    peakLoad: 0,
  }
}

export function makeCell(id: number, rng: Rng, niche: NicheId): HostCell {
  // rejection-free spread through the tissue sphere
  const r = TISSUE_RADIUS * 0.82 * Math.cbrt(nextFloat(rng))
  const z = nextRange(rng, -1, 1)
  const a = nextRange(rng, 0, Math.PI * 2)
  const s = Math.sqrt(Math.max(0, 1 - z * z))
  return {
    id,
    pos: { x: Math.cos(a) * s * r, y: Math.sin(a) * s * r, z: z * r },
    radius: CELL_RADIUS * nextRange(rng, 0.85, 1.2),
    niche,
    state: 'healthy',
    pv: null,
    pressure: 0,
    lysedHours: 0,
  }
}

export function makeAgent(id: number, stage: AgentStage, pos: Vec3, rng: Rng): Agent {
  return {
    id,
    stage,
    glide: createGlideState(pos, rng),
    mj: null,
    ageHours: 0,
    stageHours: 0,
    bfd: createBfdState(),
  }
}

/** A unit vector in a random direction (three draws: x, y, z). */
export function randomDirection(rng: Rng): Vec3 {
  return normalizeV({ x: nextRange(rng, -1, 1), y: nextRange(rng, -1, 1), z: nextRange(rng, -1, 1) })
}

/**
 * The world's random generator, copied. `nextFloat` advances an `Rng` in place,
 * so a step that drew from `world.rng` directly would change the world it was
 * given and answer differently the second time it was called. Every function
 * that takes a world and returns one draws from its own fork and hands that
 * back, which leaves the draw sequence of a linear run exactly as it was.
 */
export const forkRng = (world: ParasiteWorld): Rng => ({ ...world.rng })

/** The longest the event log gets; the oldest entries fall off. */
export const LOG_LIMIT = 48
