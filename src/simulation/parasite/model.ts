/**
 * The shape of the parasite world: its state, the player's config and the scene's constants.
 * `world.ts` re-exports all of it, and is where the rest of the app imports it from.
 *
 * Nothing here imports Three.js — the viewer derives all geometry from this
 * state each frame, exactly as the plant and gem modes do. Positions are in
 * micrometres in a tissue-local frame.
 */

import type { BehaviourState } from './behaviour/state'
import type { Rng, Vec3 } from './math'
import type { AgentStage, Compartment } from './stages'
import type { AbilityStates } from './abilities'
import type { BfdState } from './bfdSwitch'
import type { GlideState } from './glideosome'
import type { MjState } from './invasion'
import type { EgressState } from './egress'
import { DEFAULT_EFFECTORS, DEFAULT_STRESS, type EffectorFlags, type HostState, type NicheId, type StressLevers } from './hostImmunity'
import { DEFAULT_TUNING, type GameTuning } from './tuning'
import { DEFAULT_MODIFIERS, type Modifiers, type ParasiteSpeciesId } from './modifiers'

// ---------------------------------------------------------------------------
// Scene constants
// ---------------------------------------------------------------------------

/** Radius of the simulated tissue volume, µm. */
export const TISSUE_RADIUS = 55
/** Host cell radius, µm (a fibroblast/myocyte-scale target). */
export const CELL_RADIUS = 7.5
/** Host cells kept in the scene. */
export const CELL_COUNT = 24
/** Extracellular parasites simulated individually; the rest are an aggregate. */
export const MAX_AGENTS = 56
/** Cysts drawn individually. */
export const MAX_CYSTS = 64
/** Oocysts drawn individually in the environment view. */
export const MAX_OOCYSTS = 48
/** Bradyzoites at which a cyst counts as mature for objectives. */
export const MATURE_CYST_BRADYZOITES = 256
/** Lesion hours before a lysed cell is replaced by regenerated tissue. */
export const CELL_REGEN_HOURS = 30

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface Agent {
  id: number
  stage: AgentStage
  glide: GlideState
  /** Non-null while a moving junction is being built. */
  mj: MjState | null
  ageHours: number
  stageHours: number
  bfd: BfdState
}

export interface Pv {
  /** Tachyzoites (or merozoites) in the rosette. */
  parasites: number
  /** Lesion hours accumulated toward the next endodyogeny. */
  divisionTimer: number
  bfd: BfdState
  egress: EgressState
  /** The BFD1 program is running: this vacuole is becoming a cyst. */
  converting: boolean
  /** Completed division rounds, for the rosette layout. */
  generations: number
}

export interface HostCell {
  id: number
  pos: Vec3
  radius: number
  niche: NicheId
  state: 'healthy' | 'invaded' | 'lysed'
  pv: Pv | null
  /** Immune pressure felt here, 0–1. */
  pressure: number
  /** Lesion hours since lysis, for regeneration. */
  lysedHours: number
}

export interface Cyst {
  id: number
  niche: NicheId
  pos: Vec3
  diameter: number
  wall: number
  bradyzoites: number
  ageHours: number
  bfd: BfdState
  divisionTimer: number
  intact: boolean
}

export interface Oocyst {
  id: number
  sporulated: boolean
  /** Lesion hours since entering the current stage (drives sporulation). */
  hoursInStage: number
  /**
   * Shelf-life hours experienced, on the compressed environmental gear
   * (`OOCYST_AGEING`). This — not the lesion clock — is the "how long has this
   * oocyst been lying in the soil" figure the endurance objective scores.
   */
  shelfHours: number
  /** 1 → 0 as the oocyst weathers. */
  viability: number
  /** Sporulation completes at this many lesion hours, drawn from 1–5 days. */
  sporulationTarget: number
  pos: Vec3
  spin: number
}

/**
 * Shelf-life hours an oocyst survives in ideal (cool, moist, shaded) soil —
 * the documented 18-month maximum.
 */
export const OOCYST_IDEAL_SHELF_HOURS = 18 * 30 * 24

export type EventKind =
  | 'invasion'
  | 'egress'
  | 'conversion'
  | 'reactivation'
  | 'clearance'
  | 'sporulation'
  | 'passage'
  | 'host'

export interface SimEvent {
  id: number
  /** Lesion hours at which it happened. */
  hour: number
  kind: EventKind
  text: string
}

export interface Tally {
  extracellular: number
  /** Extracellular parasites beyond the individually simulated cap. */
  overflow: number
  intracellular: number
  bradyzoitesInCysts: number
  cysts: number
  matureCysts: number
  cystsByNiche: Record<NicheId, number>
  cellsLysed: number
  lyticCycles: number
  conversions: number
  reactivations: number
  failedInvasions: number
  clearances: number
  sporulatedOocysts: number
  oocystsShed: number
  peakLoad: number
}

export interface ParasiteWorld {
  rng: Rng
  compartment: Compartment
  /** Developmental clock, lesion hours. */
  lesionHours: number
  /** Biomechanical clock, action seconds. */
  actionSeconds: number
  host: HostState
  /** Cooldown/duration state of the player's secreted effectors. */
  abilities: AbilityStates
  agents: Agent[]
  cells: HostCell[]
  cysts: Cyst[]
  oocysts: Oocyst[]
  /** Extracellular parasites past MAX_AGENTS, tracked as a number. */
  overflow: number
  /** Rounds of schizogony completed in the felid gut. */
  gutCycles: number
  /** Oocysts produced by gametogony and waiting to be shed. */
  oocystsReady: number
  tally: Tally
  log: SimEvent[]
  nextId: number
  /** Set for one step when the compartment changed, so the view can reframe. */
  justPassaged: boolean
  /**
   * The behavioural layer: rodents, cats and the cat-odour field they share
   * (`behaviour/`). `null` whenever `config.behaviour` is off, which is the
   * default — and the system that steps it returns before drawing anything, so a
   * run with it off is bit-identical to one from before the layer existed.
   */
  behaviour: BehaviourState | null
}

/** Everything the player can dial. Lives in the store, passed into each step. */
export interface ParasiteConfig {
  species: ParasiteSpeciesId
  modifiers: Modifiers
  effectors: EffectorFlags
  stress: StressLevers
  immunosuppression: number
  /** Niche the bradyzoite program prefers when seeding new cysts. */
  nicheFocus: NicheId
  /** Environment: soil temperature, °C. */
  temperature: number
  /** Environment: moisture, 0–1 — oxygen for sporulation, shelter from ageing. */
  moisture: number
  /** Player-forced egress of every vacuole. */
  forceEgress: boolean
  /**
   * Run the behavioural layer: a field of rodents and cats around the simulated
   * host, in which the felid passage happens by being eaten rather than by a
   * button (`behaviour/`, research §11A). Off by default.
   */
  behaviour: boolean
  /** Win/lose thresholds for the objective layer (`tuning.ts`). */
  tuning: GameTuning
}

export const DEFAULT_CONFIG: ParasiteConfig = {
  species: 'tgondii',
  modifiers: { ...DEFAULT_MODIFIERS },
  effectors: { ...DEFAULT_EFFECTORS },
  stress: { ...DEFAULT_STRESS },
  immunosuppression: 0,
  nicheFocus: 'cnsCortex',
  temperature: 22,
  moisture: 0.6,
  forceEgress: false,
  behaviour: false,
  tuning: { ...DEFAULT_TUNING },
}

/** Lysed-cell count at which a host is considered to have a transmissible load. */
export const CARNIVORY_MIN_CYSTS = 1
