/**
 * Parasite mode's part of a session snapshot (`persistence/snapshot.ts`).
 *
 * It lives in the parasite chunk because it has to name the parasite stores and
 * vocabulary, which the first load must not reach. It registers itself when the chunk
 * is evaluated (this module is imported by `runtime.ts`), the way the mode's ticker
 * does; a part read from a save before then is held and applied at that moment.
 * `index.ts` registers the loader (a dynamic `import()` of this file), so importing a
 * file can load the chunk and check this part before anything is applied.
 *
 * Saved: the world, the config, the objective and its progress, the run's seed and the
 * fixed-step accumulator (`parasiteStore`). Not saved: the single-cell lytic sandbox,
 * a short experiment that replays from its own seed.
 */
import { encode } from '../../persistence/codec'
import {
  arr,
  bool,
  f64,
  int,
  literal,
  nullable,
  num,
  obj,
  oneOf,
  optional,
  range,
  recordOf,
  str,
  either,
  SnapshotError,
  u32,
  type Guard,
} from '../../persistence/guard'
import { registerSnapshotSection, type SnapshotSection } from '../../persistence/snapshot'
import { ODOUR_CELLS } from '../../simulation/parasite/behaviour/arena'
import type { FelidAgent } from '../../simulation/parasite/behaviour/felid'
import type { RodentAgent } from '../../simulation/parasite/behaviour/rodent'
import { BEHAVIOUR_STEP_HOURS, type BehaviourState } from '../../simulation/parasite/behaviour/state'
import { useParasiteStore, type ParasiteState } from '../../stores/parasiteStore'
import type { AbilityId, AbilityState } from '../../simulation/parasite/abilities'
import type { BfdState } from '../../simulation/parasite/bfdSwitch'
import type { EgressPhase, EgressState } from '../../simulation/parasite/egress'
import { FIXED_STEP_CLOCKS } from '../../simulation/parasite/fixedStep'
import type { GlideState } from '../../simulation/parasite/glideosome'
import type { EffectorFlags, HostState, ImmuneFields, NicheId, StressLevers } from '../../simulation/parasite/hostImmunity'
import type { MjFailure, MjPhase, MjState } from '../../simulation/parasite/invasion'
import type { Rng, Vec3 } from '../../simulation/parasite/math'
import type { Modifiers, ParasiteSpeciesId } from '../../simulation/parasite/modifiers'
import { CAMPAIGN, type CampaignProgress } from '../../simulation/parasite/campaign'
import {
  evaluateObjective,
  OBJECTIVE_IDS,
  type ObjectiveId,
  type ObjectiveProgress,
  type ObjectiveStatus,
} from '../../simulation/parasite/objectives'
import type { AgentStage, Compartment } from '../../simulation/parasite/stages'
import type { GameTuning } from '../../simulation/parasite/tuning'
import {
  MAX_AGENTS,
  MAX_CYSTS,
  MAX_OOCYSTS,
  stepWorld,
  type Agent,
  type Cyst,
  type EventKind,
  type HostCell,
  type Oocyst,
  type ParasiteConfig,
  type ParasiteWorld,
  type Pv,
  type SimEvent,
  type Tally,
} from '../../simulation/parasite/world'

const count = int(0, Number.MAX_SAFE_INTEGER)
const unit = range(0, 1)
const id = count
const NICHE = { skeletalMuscle: true, cardiacMuscle: true, retina: true, cnsCortex: true, cnsAmygdala: true } as const
const nicheId = oneOf<NicheId>(NICHE)
const ABILITY = { rop16: true, rop18rop5: true, tgist: true } as const

const vec3 = obj<Vec3>({ x: num, y: num, z: num })
const rng = obj<Rng>({ seed: u32 })

const bfd = obj<BfdState>({ bfd1: num, bfd2: num, locked: bool, everLocked: bool, committedHours: num })

const helixSign: Guard<1 | -1> = either(literal(1), literal(-1))

const glide = obj<GlideState>({
  pos: vec3,
  heading: vec3,
  up: vec3,
  helixAxis: vec3,
  cyclePhase: num,
  ringS: num,
  adhesion: num,
  speed: num,
  distance: num,
  slipping: bool,
  helixSign,
  cycles: count,
})

const mj = obj<MjState>({
  phase: oneOf<MjPhase>({
    contact: true,
    microneme: true,
    reorient: true,
    rhoptryNeck: true,
    junction: true,
    penetrating: true,
    vacuoleSealed: true,
    failed: true,
  }),
  elapsed: num,
  progress: num,
  ringFraction: num,
  ama1: num,
  ron2: num,
  failure: nullable(oneOf<MjFailure>({ ama1Shed: true, noTraction: true, hostResisted: true, detached: true })),
  cellId: id,
})

const agent = obj<Agent>({
  id,
  stage: oneOf<AgentStage>({ tachyzoite: true, bradyzoite: true, sporozoite: true, merozoite: true }),
  glide,
  mj: nullable(mj),
  ageHours: num,
  stageHours: num,
  bfd,
})

const egress = obj<EgressState>({
  phase: oneOf<EgressPhase>({ quiescent: true, acidifying: true, calciumSpike: true, perforating: true, ruptured: true, trapped: true }),
  ph: num,
  calcium: num,
  pores: count,
  elapsed: num,
  inflammation: num,
})

const pv = obj<Pv>({ parasites: count, divisionTimer: num, bfd, egress, converting: bool, generations: count })

const hostCell = obj<HostCell>({
  id,
  pos: vec3,
  radius: num,
  niche: nicheId,
  state: oneOf<HostCell['state']>({ healthy: true, invaded: true, lysed: true }),
  pv: nullable(pv),
  pressure: num,
  lysedHours: num,
})

const cyst = obj<Cyst>({
  id,
  niche: nicheId,
  pos: vec3,
  diameter: num,
  wall: num,
  bradyzoites: count,
  ageHours: num,
  bfd,
  divisionTimer: num,
  intact: bool,
})

const oocyst = obj<Oocyst>({
  id,
  sporulated: bool,
  hoursInStage: num,
  shelfHours: num,
  viability: num,
  sporulationTarget: num,
  pos: vec3,
  spin: num,
})

const simEvent = obj<SimEvent>({
  id,
  hour: num,
  kind: oneOf<EventKind>({
    invasion: true,
    egress: true,
    conversion: true,
    reactivation: true,
    clearance: true,
    sporulation: true,
    passage: true,
    host: true,
  }),
  text: str(500),
})

const tally = obj<Tally>({
  extracellular: count,
  overflow: count,
  intracellular: count,
  bradyzoitesInCysts: count,
  cysts: count,
  matureCysts: count,
  cystsByNiche: recordOf(NICHE, count),
  cellsLysed: count,
  lyticCycles: count,
  conversions: count,
  reactivations: count,
  failedInvasions: count,
  clearances: count,
  sporulatedOocysts: count,
  oocystsShed: count,
  peakLoad: count,
})

const fields = obj<ImmuneFields>({ il12: num, ifnGamma: num, irg: num, no: num, ros: num })

const host = obj<HostState>({
  health: num,
  fields,
  m2: num,
  antigenHours: num,
  immunosuppression: num,
  perceivedLoad: num,
  cellsLysed: count,
  collapsed: bool,
})

const abilityState = obj<AbilityState>({ activeHours: num, cooldownHours: num, uses: count })

const vec2 = obj<{ x: number; z: number }>({ x: num, z: num })

const rodent = obj<RodentAgent>({
  id,
  pos: vec2,
  heading: num,
  burrow: vec2,
  hunger: unit,
  // aversion runs 1 (intact) down past 0 into attraction; the floor is a tuning constant
  fearGain: range(-4, 1),
  infectedHours: nullable(num),
  ageHours: num,
  lifespanHours: num,
  alive: bool,
})

const felid = obj<FelidAgent>({
  id,
  pos: vec2,
  territory: vec2,
  range: num,
  circuit: num,
  pursuingId: nullable(id),
  kills: count,
})

/**
 * The arena. The odour field is a `Float64Array` of exactly ODOUR_CELLS² cells —
 * `codec.ts` writes it as base64 of its bytes, so it round-trips bit for bit.
 * The caps are generous: the bench runs 200 rodents, the default arena 24.
 */
const behaviourState = obj<BehaviourState>({
  settleHours: range(0, BEHAVIOUR_STEP_HOURS),
  settles: count,
  rodents: arr(rodent, 512),
  cats: arr(felid, 64),
  odour: f64(ODOUR_CELLS * ODOUR_CELLS),
  focalId: int(-1, Number.MAX_SAFE_INTEGER),
  firstPredationHour: nullable(num),
  transmitted: bool,
  predations: count,
  deaths: count,
  reinfections: count,
  focalDied: bool,
  focalPredated: bool,
  nextId: count,
})

/** Generous caps: the sim holds at most MAX_AGENTS / MAX_CYSTS / MAX_OOCYSTS, and a few hundred host cells. */
export const world = obj<ParasiteWorld>({
  rng,
  compartment: oneOf<Compartment>({ environment: true, intermediateTissue: true, felidGut: true }),
  lesionHours: num,
  actionSeconds: num,
  host,
  abilities: recordOf<AbilityId, AbilityState>(ABILITY, abilityState),
  agents: arr(agent, MAX_AGENTS * 4),
  cells: arr(hostCell, 4096),
  cysts: arr(cyst, MAX_CYSTS * 4),
  oocysts: arr(oocyst, MAX_OOCYSTS * 4),
  overflow: count,
  gutCycles: count,
  oocystsReady: count,
  tally,
  log: arr(simEvent, 1024),
  nextId: count,
  justPassaged: bool,
  behaviour: nullable(behaviourState),
})

export const config = obj<ParasiteConfig>({
  species: oneOf<ParasiteSpeciesId>({ tgondii: true, ncaninum: true, hhammondi: true, bbesnoiti: true }),
  modifiers: obj<Modifiers>({ deltaBfd1: bool, deltaPlp1: bool, deltaMic2: bool, lockedLatency: bool }),
  effectors: recordOf<keyof EffectorFlags, boolean>(ABILITY, bool),
  stress: obj<StressLevers>({ alkaline: unit, starvation: unit, heatShock: unit }),
  immunosuppression: unit,
  nicheFocus: nicheId,
  temperature: range(-60, 80),
  moisture: unit,
  forceEgress: bool,
  behaviour: bool,
  tuning: obj<GameTuning>({
    latentTarget: count,
    hostFloor: unit,
    holdDays: range(0, 10_000),
    matureDiameterUm: range(0, 10_000),
    attractionDays: range(0, 10_000),
  }),
})

const objectiveId = oneOf<ObjectiveId>({
  latentPassage: true,
  amygdalaGarden: true,
  fatalAttraction: true,
  completeCycle: true,
  fullCircle: true,
  oocystWinter: true,
  runaway: true,
})

/**
 * Campaign progress. It rides in this section rather than a key of its own so a
 * save, an export and a share link all carry the same position in the
 * progression as the run they were taken from.
 */
const campaign = obj<CampaignProgress>({
  stage: int(0, CAMPAIGN.length - 1),
  cleared: arr(objectiveId, OBJECTIVE_IDS.length),
})

const progress = obj<ObjectiveProgress>({
  status: oneOf<ObjectiveStatus>({ active: true, won: true, lost: true }),
  progress: num,
  metric: str(500),
  detail: arr(str(500), 64),
  reason: optional(str(500)),
})

export type ParasiteData = Pick<
  ParasiteState,
  'world' | 'config' | 'objective' | 'progress' | 'seed' | 'accumulator' | 'campaign'
>

const parasiteData = obj<ParasiteData>({
  world,
  config,
  objective: objectiveId,
  progress,
  seed: u32,
  accumulator: range(0, 1),
  campaign,
})

export function captureParasite(s: ParasiteState = useParasiteStore.getState()): ParasiteData {
  return {
    world: s.world,
    config: s.config,
    objective: s.objective,
    progress: s.progress,
    seed: s.seed,
    accumulator: s.accumulator,
    campaign: s.campaign,
  }
}

export function prepareParasite(raw: unknown): ParasiteData {
  const d = parasiteData(raw, 'parasite')
  if (d.accumulator >= 1) throw new SnapshotError('parasite.accumulator: expected less than one step')
  const ids = new Set(d.world.cells.map((c) => c.id))
  if (ids.size !== d.world.cells.length) throw new SnapshotError('parasite.world.cells: two cells share an id')
  try {
    // stepWorld and the objective are pure; one step on the parsed world must run and stay finite
    const next = stepWorld(d.world, d.config, FIXED_STEP_CLOCKS)
    if (![next.host.health, next.lesionHours, next.actionSeconds].every(Number.isFinite)) throw new Error('not finite')
    evaluateObjective(d.objective, d.world, d.config)
  } catch (e) {
    throw new SnapshotError(`parasite: the saved run does not play (${e instanceof Error ? e.message : String(e)})`)
  }
  return d
}

export const parasiteSection: SnapshotSection = {
  capture: () => encode(captureParasite()),
  prepare: (raw) => {
    const d = prepareParasite(raw)
    return () => useParasiteStore.setState(d)
  },
}

registerSnapshotSection('parasite', parasiteSection)
