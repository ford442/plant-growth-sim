/** The plain data of a stem cross-section. */

import type { SeasonInput } from '../climate'
import type { PhenologyState } from '../phenology'

export type TissueCellKind = 'xylem' | 'phloem'
export type TissueCellVariant = 'vessel' | 'fibre' | 'sieve' | 'companion'

/** A xylem or phloem cell that has left the cambium. Immutable once mature. */
export interface TissueCell {
  kind: TissueCellKind
  variant: TissueCellVariant
  /** Current radial thickness. */
  size: number
  /** Radial thickness at birth (half a cambial cell). */
  birthSize: number
  /** Radial thickness once fully enlarged. */
  target: number
  /** 0–1 enlargement progress; only advances while turgor allows growth. */
  expand: number
  /** 0–1 wall maturation; xylem cells die (lumen empties) as it completes. */
  maturity: number
  /** Season index the cell was born in. */
  ring: number
  /** Born in the first half of the season. */
  early: boolean
  /** Per-cell random 0–1, for stable visual variation. */
  tone: number
}

export interface CambialCell {
  /** 0–1 progress through the cell cycle; 1 is cell division. */
  cycle: number
  /** Radial thickness (a function of `cycle`, kept for convenience). */
  size: number
}

export interface RadialFile {
  /** Inner → outer: oldest wood first, newest next to the cambium. */
  xylem: TissueCell[]
  cambium: CambialCell
  /** Inner → outer: newest next to the cambium, oldest (about to be crushed) last. */
  phloem: TissueCell[]
  /** Xylem cells that have left the window, and their summed thickness. */
  retired: number
  retiredSize: number
  /** Xylem made since the last phloem cell. */
  sincePhloem: number
  /** This file's cell-cycle speed relative to the species mean. */
  pace: number
  rng: number
}

/** Per-season totals. `width`/`earlyWidth`/`cells` only count wood that has left the window. */
export interface RingRecord {
  index: number
  width: number
  earlyWidth: number
  cells: number
  births: number
  /** Σ (1 − enlargement response) over births; divide by `births` for mean stress. */
  stress: number
}

export interface TissueState {
  /** Tissue clock, simulation days. */
  t: number
  files: RadialFile[]
  /** One record per season so far, `rings[i].index === i`. */
  rings: RingRecord[]
  /** Cambial divisions since the start, summed over files. */
  divisions: number
  /** The climate's season at the last step; null under hand-set weather. */
  calendar: TissueSeason | null
  /**
   * Current ring minus `seasonIndex(t)`. 0 for a stem that never saw a climate; it keeps the
   * ring count continuous when the climate is switched on and off.
   */
  ringOffset: number
}

/** The time of the year as the cambium feels it. */
export interface TissueSeason {
  /** Counts winters: a new value starts a new ring. */
  year: number
  /** Position in the growing season, 0–1 (below 0 before it, above 1 after it). */
  phase: number
  /** The plant is at rest: the cambium does not divide, whatever the weather. */
  dormant: boolean
}

/** The season for a plant's wood: the climate's calendar, and rest while the plant itself rests. */
export function tissueSeason(season: SeasonInput | null, phenology: PhenologyState): TissueSeason | null {
  if (!season) return null
  const { stage } = phenology
  return { year: season.ringYear, phase: season.ringPhase, dormant: stage === 'dormant' || stage === 'dead' }
}
