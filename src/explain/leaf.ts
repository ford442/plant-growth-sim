/** What the stomata are doing and why, for the leaf view's status strip (pure). */
import { m } from '../i18n'
import { LIMIT_THRESHOLD, type LeafState } from '../simulation/physiology'

export type LeafStatusId = 'open' | 'held' | 'shut' | 'dark' | 'bare'

/** A pore less open than this is drawn, and called, shut. */
const SHUT = 0.15

/** Why stomata are not as open as the light asks: thirsty air, roots or a stem that cannot keep up, or several. */
export function shutReasons(leaf: Pick<LeafState, 'dryAir' | 'thirst' | 'water'>, waterStatus: number, supply: number): string[] {
  const t = m.explain.plant.shut
  const out: string[] = []
  if (leaf.dryAir < LIMIT_THRESHOLD) out.push(t.air)
  if (supply < LIMIT_THRESHOLD) out.push(t.soil)
  else if (leaf.thirst < LIMIT_THRESHOLD) out.push(leaf.water < waterStatus ? t.stem : t.plant)
  return out
}

export interface LeafStatus {
  id: LeafStatusId
  text: string
}

/** `leaf` with how open its stomata are, what that leaves of photosynthesis, and how much leaf there is. */
export function leafStatus(leaf: LeafState & { stomata: number; carbon: number; leaves: number }, waterStatus: number, supply: number): LeafStatus {
  const t = m.leaf.why
  if (leaf.leaves <= 0.001) return { id: 'bare', text: t.bare }
  if (leaf.opening < SHUT) return { id: 'dark', text: t.dark }
  if (leaf.carbon >= LIMIT_THRESHOLD) return { id: 'open', text: t.open }
  const id = leaf.stomata < SHUT ? 'shut' : 'held'
  const reasons = shutReasons(leaf, waterStatus, supply)
  return { id, text: reasons.length ? t.held(reasons, Math.round(100 * (1 - leaf.carbon))) : t.moving }
}
