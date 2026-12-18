/**
 * The gem section: the stone, its formation conditions, the growing crystal and the
 * clock's part-step (`gemStore`).
 */
import { encode } from '../codec'
import { obj, range, SnapshotError } from '../guard'
import { crystalState, gemstoneId, geology } from '../schemas'
import type { SnapshotSection } from '../section'
import { useGemStore, type GemState } from '../../stores/gemStore'
import { createCrystalState, stepCrystal } from '../../simulation/CrystalGrowth'
import { CRYSTAL_STEP_DAYS } from '../../simulation/clock'

export type GemData = Pick<GemState, 'gemstone' | 'geology' | 'crystal' | 'clockAccumulator'>

const gemData = obj<GemData>({ gemstone: gemstoneId, geology, crystal: crystalState, clockAccumulator: range(0, 1) })

export function captureGem(s: GemState = useGemStore.getState()): GemData {
  return { gemstone: s.gemstone, geology: s.geology, crystal: s.crystal, clockAccumulator: s.clockAccumulator }
}

export function prepareGem(raw: unknown): GemData {
  const d = gemData(raw, 'gem')
  if (d.clockAccumulator >= 1) throw new SnapshotError('gem.clockAccumulator: expected less than one step')
  // one face distance per face family of this stone, in the specimen and in every growth zone
  const families = createCrystalState(d.gemstone, d.geology).h.length
  if (d.crystal.h.length !== families) throw new SnapshotError(`gem.crystal.h: ${d.gemstone} has ${families} face families`)
  if (d.crystal.zones.some((z) => z.h.length !== families)) throw new SnapshotError('gem.crystal.zones: wrong number of face distances')
  if (d.crystal.nuclei.length === 0) throw new SnapshotError('gem.crystal.nuclei: the specimen is missing')

  try {
    const next = stepCrystal(d.crystal, d.gemstone, d.geology, CRYSTAL_STEP_DAYS)
    if (![next.age, next.velocity, ...next.h].every(Number.isFinite)) throw new Error('not finite')
  } catch (e) {
    throw new SnapshotError(`gem: the saved crystal does not run (${e instanceof Error ? e.message : String(e)})`)
  }
  return d
}

export const gemSection: SnapshotSection = {
  capture: () => encode(captureGem()),
  prepare: (raw) => {
    const d = prepareGem(raw)
    return () => useGemStore.setState(d)
  },
}
