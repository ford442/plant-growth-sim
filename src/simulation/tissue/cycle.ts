/** The tissue's two rhythms: one cambial cell's cycle, and the season a ring is laid down in. */

import { clamp01, smoothstep } from './math'
import type { TissueState } from './state'

/** Radial thickness of a cambial cell just before it divides. Real cambium is thin. */
export const CAMBIAL_SIZE = 12
/** One growth season = one ring, in simulation days, when no climate gives the real ones. */
export const SEASON_DAYS = 20
/** Tail of each season in which the cambium rests (ring boundary forms). */
export const DORMANT_FRACTION = 0.12

/**
 * Cell-cycle landmarks as fractions of one cycle. The proportions are
 * exaggerated towards mitosis (real M phase is a few percent of the cycle) so
 * that division is watchable at normal playback speed.
 */
export const CYCLE = {
  G1_END: 0.3,
  S_END: 0.52,
  /** G2/M checkpoint: a cell must pass it to start mitosis. */
  M_START: 0.68,
  PROPHASE_END: 0.75,
  METAPHASE_END: 0.82,
  ANAPHASE_END: 0.9,
} as const

export type CyclePhase = 'G1' | 'S' | 'G2' | 'prophase' | 'metaphase' | 'anaphase' | 'telophase'

export function cyclePhase(cycle: number): CyclePhase {
  if (cycle < CYCLE.G1_END) return 'G1'
  if (cycle < CYCLE.S_END) return 'S'
  if (cycle < CYCLE.M_START) return 'G2'
  if (cycle < CYCLE.PROPHASE_END) return 'prophase'
  if (cycle < CYCLE.METAPHASE_END) return 'metaphase'
  if (cycle < CYCLE.ANAPHASE_END) return 'anaphase'
  return 'telophase'
}

export const isMitotic = (cycle: number) => cycle >= CYCLE.M_START

/** Cell-plate progress 0–1: it only grows during telophase/cytokinesis. */
export const cellPlateProgress = (cycle: number) =>
  clamp01((cycle - CYCLE.ANAPHASE_END) / (1 - CYCLE.ANAPHASE_END))

/** Radial thickness of a cambial cell at a given point of its cycle: half → full by G2. */
export function cambialSizeAt(cycle: number): number {
  const half = CAMBIAL_SIZE / 2
  return half + half * smoothstep(0, CYCLE.M_START, cycle)
}

/** Position in the current season, 0–1. */
export const seasonPhase = (t: number) => (t % SEASON_DAYS) / SEASON_DAYS
export const seasonIndex = (t: number) => Math.floor(t / SEASON_DAYS)
export const isDormant = (phase: number) => phase >= 1 - DORMANT_FRACTION
/** The ring being laid down now. */
export const currentRing = (s: Pick<TissueState, 't' | 'ringOffset'>) => s.ringOffset + seasonIndex(s.t)
/** Is the cambium at rest for the season? */
export const isResting = (s: Pick<TissueState, 't' | 'calendar'>) =>
  s.calendar ? s.calendar.dormant : isDormant(seasonPhase(s.t))
/** 1 at the start of the season (earlywood), falling to 0 by late summer. */
export const earlywoodness = (phase: number) => 1 - smoothstep(0.08, 0.62, phase)
