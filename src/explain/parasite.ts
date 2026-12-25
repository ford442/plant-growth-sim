/** What is going on in the host right now: the immune fields, where the parasites are, the last event. Pure. */
import { pm } from '../i18n/parasite'
import { effectiveImmunity } from '../simulation/parasite/bfdSwitch'
import { LYTIC_PHASE_DEFS, type LyticState } from '../simulation/parasite/lytic/sandbox'
import type { ParasiteWorld } from '../simulation/parasite/model'

/** Effective immunity below this has not yet started to matter. */
const NAIVE = 0.15

function immunity(world: ParasiteWorld): string {
  const t = pm.explain
  const { host } = world
  const { ifnGamma, irg } = host.fields
  if (host.health <= 0) return t.hostDead
  if (host.collapsed) return t.collapsed(Math.round(ifnGamma * 100))
  if (host.immunosuppression > 0.5) return t.suppressed(Math.round(host.immunosuppression * 100))
  if (effectiveImmunity(ifnGamma, irg) < NAIVE) return t.naive
  return t.fighting(Math.round(ifnGamma * 100), Math.round(irg * 100))
}

function whereabouts(world: ParasiteWorld): string {
  const t = pm.explain
  const { tally } = world
  if (tally.cysts > 0) return t.cysts(tally.cysts)
  // the tally is filled in by the first step; before that the free parasites are the agents
  const free = tally.extracellular + tally.overflow || world.agents.length + world.overflow
  if (free + tally.intracellular === 0) return t.cleared
  return tally.intracellular >= free ? t.replicating : t.hunting
}

export function explainParasite(world: ParasiteWorld): string[] {
  const t = pm.explain
  const out =
    world.compartment === 'felidGut' ? [t.gut] : world.compartment === 'environment' ? [t.soil] : [immunity(world), whereabouts(world)]
  const last = world.log.at(-1)
  // a dead host has nothing left to report
  if (last && world.host.health > 0) out.push(t.latest(last.text))
  return out.slice(0, 3)
}

/** The lytic sandbox has one story: the phase it is in. */
export function explainLytic(state: LyticState): string[] {
  const def = LYTIC_PHASE_DEFS[state.phase]
  return [`${def.name}: ${def.note}`]
}
