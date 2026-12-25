/**
 * Passage actions — the transmission routes that close the life cycle. Each is
 * pure: it takes a world, returns a new one and draws from its own fork of the
 * world's generator.
 */

import { nextFloat, nextRange, scaleV } from './math'
import { OOCYSTS_PER_SHED, SPORULATION_MAX_HOURS, SPORULATION_MIN_HOURS, SPOROZOITES_PER_OOCYST } from './stages'
import { createHostState, pickNiche } from './hostImmunity'
import { PARASITE_SPECIES } from './modifiers'
import { forkRng, LOG_LIMIT, makeAgent, makeCell, randomDirection } from './entities'
import {
  CARNIVORY_MIN_CYSTS,
  CELL_COUNT,
  MAX_OOCYSTS,
  TISSUE_RADIUS,
  type Agent,
  type EventKind,
  type HostCell,
  type Oocyst,
  type ParasiteConfig,
  type ParasiteWorld,
  type SimEvent,
} from './model'

/**
 * A felid eats the infected intermediate host. Bradyzoites from the cysts
 * enter enterocytes, where the sexual cycle can run.
 */
export function enterFelidGut(world: ParasiteWorld, cfg: ParasiteConfig): ParasiteWorld {
  const inoculum = Math.min(8, Math.max(1, world.cysts.filter((c) => c.intact).length))
  const rng = forkRng(world)
  const cells: HostCell[] = []
  for (let i = 0; i < CELL_COUNT; i++) cells.push(makeCell(i, rng, 'skeletalMuscle'))
  const agents: Agent[] = []
  for (let i = 0; i < inoculum; i++) {
    const dir = randomDirection(rng)
    const a = makeAgent(world.nextId + i, 'bradyzoite', scaleV(dir, TISSUE_RADIUS * 0.5), rng)
    agents.push(a)
  }
  return {
    ...world,
    rng,
    compartment: 'felidGut',
    host: createHostState(cfg.immunosuppression),
    cells,
    agents,
    overflow: 0,
    gutCycles: 0,
    oocystsReady: 0,
    nextId: world.nextId + inoculum + 1,
    log: appendLog(world, 'passage', `A cat ate the host. ${inoculum} cysts opened in the felid gut.`),
    justPassaged: true,
  }
}

/**
 * Move to the environment compartment with a cohort of freshly deposited
 * (unsporulated) oocysts. Used both by felid shedding and by scenarios that
 * start in soil.
 */
export function seedEnvironment(world: ParasiteWorld, count = 24): ParasiteWorld {
  const rng = forkRng(world)
  const oocysts: Oocyst[] = []
  const n = Math.min(MAX_OOCYSTS, count)
  for (let i = 0; i < n; i++) {
    oocysts.push({
      id: world.nextId + i,
      sporulated: false,
      hoursInStage: 0,
      shelfHours: 0,
      viability: 1,
      sporulationTarget: nextRange(rng, SPORULATION_MIN_HOURS, SPORULATION_MAX_HOURS),
      pos: {
        x: nextRange(rng, -1, 1) * 40,
        y: nextRange(rng, -0.2, 0.2) * 6,
        z: nextRange(rng, -1, 1) * 40,
      },
      spin: nextFloat(rng) * Math.PI * 2,
    })
  }
  return {
    ...world,
    rng,
    compartment: 'environment',
    oocysts,
    agents: [],
    overflow: 0,
    nextId: world.nextId + n + 1,
    // a run that begins in soil has no host history to carry over
    log: [
      ...(world.lesionHours === 0 ? [] : world.log),
      {
        id: world.nextId + n,
        hour: world.lesionHours,
        kind: 'passage' as const,
        text: `${n} oocysts deposited in soil — unsporulated, and not yet infectious.`,
      },
    ],
    justPassaged: true,
  }
}

/**
 * Gametogony completed: the felid sheds oocysts into soil and water. Returns a
 * world in the environment compartment with individual oocysts to watch.
 */
export function shedToEnvironment(world: ParasiteWorld, count = 24): ParasiteWorld {
  const seeded = seedEnvironment(world, Math.min(count, Math.max(1, world.oocystsReady)))
  return {
    ...seeded,
    oocystsReady: 0,
    gutCycles: 0,
    tally: { ...seeded.tally, oocystsShed: seeded.tally.oocystsShed + OOCYSTS_PER_SHED },
    log: appendLog(
      world,
      'passage',
      `Oocysts shed into soil — ${OOCYSTS_PER_SHED.toLocaleString()} per cycle in reality; ${seeded.oocysts.length} tracked here.`,
    ),
  }
}

/** A new intermediate host ingests sporulated oocysts from the environment. */
export function ingestOocysts(world: ParasiteWorld, cfg: ParasiteConfig): ParasiteWorld {
  const viable = world.oocysts.filter((o) => o.sporulated && o.viability > 0)
  const inoculum = Math.min(8, Math.max(1, viable.length * SPOROZOITES_PER_OOCYST))
  const rng = forkRng(world)
  const cells: HostCell[] = []
  for (let i = 0; i < CELL_COUNT; i++) {
    cells.push(makeCell(i, rng, pickNiche(nextFloat(rng), { [cfg.nicheFocus]: 0.45 })))
  }
  const agents: Agent[] = []
  for (let i = 0; i < inoculum; i++) {
    const dir = randomDirection(rng)
    agents.push(makeAgent(world.nextId + i, 'sporozoite', scaleV(dir, TISSUE_RADIUS * 0.6), rng))
  }
  return {
    ...world,
    rng,
    compartment: 'intermediateTissue',
    host: createHostState(cfg.immunosuppression),
    cells,
    agents,
    cysts: [],
    overflow: 0,
    oocysts: world.oocysts.filter((o) => !o.sporulated),
    nextId: world.nextId + inoculum + 1,
    log: appendLog(
      world,
      'passage',
      `A new intermediate host swallowed ${viable.length} sporulated oocysts — ${inoculum} sporozoites excysted.`,
    ),
    justPassaged: true,
  }
}

function appendLog(world: ParasiteWorld, kind: EventKind, text: string): SimEvent[] {
  const log = world.log.slice()
  log.push({ id: world.nextId, hour: world.lesionHours, kind, text })
  if (log.length > LOG_LIMIT) log.splice(0, log.length - LOG_LIMIT)
  return log
}

/** Which passage is available from the current state, if any. */
export function availablePassage(
  world: ParasiteWorld,
  cfg: ParasiteConfig,
): { id: 'felid' | 'shed' | 'ingest'; label: string; detail: string } | null {
  if (world.compartment === 'intermediateTissue') {
    const cysts = world.cysts.filter((c) => c.intact).length
    if (cysts < CARNIVORY_MIN_CYSTS) return null
    if (!PARASITE_SPECIES[cfg.species].felidCycle) return null
    return {
      id: 'felid',
      label: '🐈 Be eaten by a cat',
      detail: `${cysts} tissue cyst${cysts === 1 ? '' : 's'} ready for the definitive host.`,
    }
  }
  if (world.compartment === 'felidGut') {
    return world.oocystsReady > 0
      ? {
          id: 'shed',
          label: '🌱 Shed oocysts',
          detail: `${world.oocystsReady} zygote${world.oocystsReady === 1 ? '' : 's'} ready to pass into soil.`,
        }
      : null
  }
  const viable = world.oocysts.filter((o) => o.sporulated && o.viability > 0).length
  return viable > 0
    ? { id: 'ingest', label: '🐁 Infect a new host', detail: `${viable} sporulated oocyst${viable === 1 ? '' : 's'} viable.` }
    : null
}
