/**
 * The extracellular parasites: each one, in turn, survives or not, then either
 * works on its junction or glides. After them, the overflow pool feeds the
 * scene's free slots and this step's new parasites join the list.
 */

import { makeAgent, randomDirection } from '../entities'
import { nextTransition } from '../lifeCycleGraph'
import { scaleV } from '../math'
import { MAX_AGENTS, TISSUE_RADIUS, type Agent } from '../model'
import type { AgentStage } from '../stages'
import { logEvent, type Draft, type System } from './draft'
import { clearOverflow, killedOutside } from './immunity'
import { advanceJunction } from './invasion'
import { glide } from './motility'

/**
 * Stage transitions for free parasites (sporozoite → tachyzoite needs a PV, so
 * free sporozoites just persist until they invade). False if the parasite left
 * the agent pool: gametes → zygote → oocyst.
 */
function develop(d: Draft, agent: Agent): boolean {
  const { compartment } = d.world
  const t = nextTransition({
    stage: agent.stage,
    compartment,
    hoursInStage: agent.stageHours,
    bfd: agent.bfd,
    immunity: d.immunity,
    modifiers: d.mods,
    inVacuole: false,
    bile: compartment === 'felidGut' ? 0.8 : 0.1,
  })
  if (t?.id === 'gametogony') {
    d.oocystsReady++
    logEvent(d, 'passage', 'A merozoite completed gametogony — one more oocyst.')
    return false
  }
  if (t && (t.to === 'tachyzoite' || t.to === 'bradyzoite' || t.to === 'merozoite' || t.to === 'sporozoite')) {
    agent.stage = t.to as AgentStage
    agent.stageHours = 0
  }
  return true
}

export const extracellular: System = (d, _cfg, clocks, rng) => {
  for (const prev of d.world.agents) {
    const agent: Agent = { ...prev, glide: prev.glide, bfd: prev.bfd }
    agent.ageHours += clocks.lesion
    agent.stageHours += clocks.lesion

    if (killedOutside(d, agent, clocks.lesion, rng)) continue

    if (agent.mj) {
      if (advanceJunction(d, agent, agent.mj, clocks.action, rng)) d.agents.push(agent)
      continue
    }

    glide(d, agent, clocks.action, rng)
    if (develop(d, agent)) d.agents.push(agent)
  }
}

export const overflowPool: System = (d, _cfg, clocks, rng) => {
  // Refill the scene from the overflow pool as slots free up. The pool is a
  // fractional aggregate (immunity eats a fraction of it per step), so a whole
  // parasite has to be there to draw — `> 0` would hand a slot to a 0.3 of a
  // parasite and leave the pool negative.
  while (d.overflow >= 1 && d.agents.length + d.spawned.length < MAX_AGENTS) {
    const dir = randomDirection(rng)
    d.spawned.push(makeAgent(d.nextId++, 'tachyzoite', scaleV(dir, TISSUE_RADIUS * 0.7), rng))
    d.overflow--
  }
  clearOverflow(d, clocks.lesion)
  d.agents.push(...d.spawned)
}
