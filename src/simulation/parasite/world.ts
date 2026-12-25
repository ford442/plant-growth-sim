/**
 * The parasite world: one pure step function over agents, host cells,
 * vacuoles, cysts and oocysts, and the state it is made of.
 *
 * The step is an ordered list of systems (`systems/`) over one draft of the next
 * world. Nothing here imports Three.js — the viewer derives all geometry from
 * this state each frame, exactly as the plant and gem modes do. Positions are
 * in micrometres in a tissue-local frame.
 */

import { nextFloat, createRng, scaleV } from './math'
import { advanceClocks, type Clocks } from './stages'
import { createAbilityStates } from './abilities'
import { createHostState, pickNiche } from './hostImmunity'
import { PARASITE_SPECIES } from './modifiers'
import { enterFelidGut } from './passage'
import { emptyTally, makeAgent, makeCell, randomDirection } from './entities'
import {
  CELL_COUNT,
  DEFAULT_CONFIG,
  TISSUE_RADIUS,
  type Agent,
  type HostCell,
  type ParasiteConfig,
  type ParasiteWorld,
} from './model'
import { createBehaviour } from './behaviour/state'
import { commit, createDraft, type System } from './systems/draft'
import { extracellular, overflowPool } from './systems/agents'
import { behaviour } from './systems/behaviour'
import { cysts } from './systems/cysts'
import { hostResponse } from './systems/immunity'
import { oocysts } from './systems/oocysts'
import { hostTally, soilTally } from './systems/tally'
import { vacuoles } from './systems/vacuoles'

export * from './model'
export { availablePassage, enterFelidGut, ingestOocysts, seedEnvironment, shedToEnvironment } from './passage'

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

/**
 * A fresh run. `inoculum` seeds the tissue with sporozoites (as an oral oocyst
 * infection would); the environment compartment starts with shed oocysts.
 */
export function createWorld(cfg: ParasiteConfig = DEFAULT_CONFIG, seed = 20260812, inoculum = 4): ParasiteWorld {
  const rng = createRng(seed)
  const cells: HostCell[] = []
  for (let i = 0; i < CELL_COUNT; i++) {
    cells.push(makeCell(i, rng, pickNiche(nextFloat(rng), { [cfg.nicheFocus]: 0.45 })))
  }
  const agents: Agent[] = []
  for (let i = 0; i < inoculum; i++) {
    const dir = randomDirection(rng)
    agents.push(makeAgent(CELL_COUNT + i, 'sporozoite', scaleV(dir, TISSUE_RADIUS * 0.6), rng))
  }
  // Last, and only when asked for: with the layer off nothing is drawn here, so
  // the draw sequence of every run recorded before it existed is untouched.
  const arena = cfg.behaviour ? createBehaviour(rng, CELL_COUNT + inoculum + 1) : null
  return {
    rng,
    compartment: 'intermediateTissue',
    lesionHours: 0,
    actionSeconds: 0,
    host: createHostState(cfg.immunosuppression),
    abilities: createAbilityStates(),
    agents,
    cells,
    cysts: [],
    oocysts: [],
    overflow: 0,
    gutCycles: 0,
    oocystsReady: 0,
    tally: emptyTally(),
    log: [
      {
        id: 0,
        hour: 0,
        kind: 'passage',
        text: `${PARASITE_SPECIES[cfg.species].short}: ${inoculum} sporozoites excysted into host tissue.`,
      },
    ],
    nextId: arena === null ? CELL_COUNT + inoculum + 1 : arena.nextId,
    justPassaged: true,
    behaviour: arena,
  }
}

// ---------------------------------------------------------------------------
// Step
// ---------------------------------------------------------------------------

/** In a host (intermediate tissue or felid gut), in this order. */
const HOST_SYSTEMS: readonly System[] = [
  vacuoles, // host cells: clearance, latency switch, replication, egress
  extracellular, // free parasites: exposure, invasion, motility
  overflowPool, // the parasites past the scene cap
  cysts, // bradyzoites, and reactivation
  hostResponse, // immune fields and health
  behaviour, // the arena around the host: rodents, cats, cat odour
  // last, so the counts describe the world being committed: the arena can end a
  // carrier and close its cysts, and an objective may resolve on this very step
  hostTally,
]

/** In soil and water there are only oocysts. */
const ENVIRONMENT_SYSTEMS: readonly System[] = [oocysts, soilTally, behaviour]

/**
 * One simulation step. Pure: `world` is never modified, and the same
 * `(world, cfg, clocks)` always gives the same result. `clocks` comes from
 * `advanceClocks(dt, speed)`, so the caller owns the shared play/pause and speed.
 */
export function stepWorld(world: ParasiteWorld, cfg: ParasiteConfig, clocks: Clocks): ParasiteWorld {
  if (clocks.action <= 0 && clocks.lesion <= 0) return world
  const draft = createDraft(world, cfg, clocks)
  for (const system of world.compartment === 'environment' ? ENVIRONMENT_SYSTEMS : HOST_SYSTEMS) {
    system(draft, cfg, clocks, draft.rng)
  }
  const next = commit(draft)
  // A cat ate the carrier. The passage itself is the function it always was —
  // the behavioural layer only decides *when* it is called, instead of a button.
  return draft.predation ? enterFelidGut(next, cfg) : next
}

/**
 * Is there no parasite left anywhere in this world? The "too passive" loss: the
 * host cleared the acute infection and no cyst was banked before it did.
 *
 * An intact cyst counts as alive even with every tachyzoite gone — that *is*
 * latency, and it is the state the primary objective is trying to reach. Only
 * when the vacuoles, the free parasites, the overflow aggregate, the cysts, the
 * gut's waiting zygotes and the soil's viable oocysts are all empty has the
 * lineage actually ended.
 */
export function parasiteExtinct(world: ParasiteWorld): boolean {
  if (world.agents.length > 0) return false
  // the aggregate is fractional; less than one parasite is none
  if (world.overflow >= 1) return false
  if (world.cells.some((c) => c.pv !== null)) return false
  if (world.cysts.some((c) => c.intact)) return false
  if (world.oocystsReady > 0) return false
  return !world.oocysts.some((o) => o.viability > 0)
}

/** Convenience for callers that only have a real dt and the shared speed. */
export function stepWorldRealtime(
  world: ParasiteWorld,
  cfg: ParasiteConfig,
  dtSeconds: number,
  speed: number,
): ParasiteWorld {
  return stepWorld(world, cfg, advanceClocks(dtSeconds, speed))
}
