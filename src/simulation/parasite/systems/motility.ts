/** Free gliding: seek the nearest invadable cell and commit to a junction on contact. */

import { beginInvasion, willAttempt } from '../invasion'
import { stepGlide } from '../glideosome'
import { clamp01, distV, lengthV, normalizeV, scaleV, subV, type Rng, type Vec3 } from '../math'
import { TISSUE_RADIUS, type Agent, type HostCell } from '../model'
import type { Draft } from './draft'

function nearestTarget(cells: HostCell[], pos: Vec3): HostCell | null {
  let best: HostCell | null = null
  let bestD = Infinity
  for (const c of cells) {
    if (c.state !== 'healthy') continue
    const d = distV(c.pos, pos)
    if (d < bestD) {
      bestD = d
      best = c
    }
  }
  return best
}

export function glide(d: Draft, agent: Agent, dtA: number, rng: Rng): void {
  const { deltaMic2 } = d.mods
  const target = nearestTarget(d.cells, agent.glide.pos)
  const toTarget = target ? subV(target.pos, agent.glide.pos) : null
  const substrate = target ? clamp01(1 - (lengthV(toTarget!) - target.radius) / 25) * 0.9 + 0.1 : 0.35

  agent.glide = stepGlide(agent.glide, {
    dtSeconds: dtA,
    substrate,
    adhesin: !deltaMic2,
    rng,
    bias: toTarget ?? undefined,
    biasStrength: deltaMic2 ? 0.05 : 0.55,
  })

  // keep the parasite inside the tissue volume
  const r = lengthV(agent.glide.pos)
  if (r > TISSUE_RADIUS) {
    const inward = scaleV(normalizeV(agent.glide.pos), -1)
    agent.glide = {
      ...agent.glide,
      pos: scaleV(normalizeV(agent.glide.pos), TISSUE_RADIUS),
      heading: inward,
    }
  }

  // contact → commit to a junction
  if (target) {
    const gap = distV(agent.glide.pos, target.pos) - target.radius
    if (gap < 1.2 && willAttempt(rng, substrate, !deltaMic2)) {
      agent.mj = beginInvasion(target.id)
    }
  }
}
