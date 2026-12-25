import { beforeEach, describe, expect, it } from 'vitest'
import { encode } from '../../persistence/codec'
import {
  applySnapshot,
  clearPendingSections,
  pendingSection,
  readSnapshot,
  serializeSnapshot,
  toSnapshot,
} from '../../persistence/snapshot'
import { useParasiteStore, type ParasiteState } from '../../stores/parasiteStore'
import { useTimeStore } from '../../stores/timeStore'
// registers the parasite section's loader, as the first load does (the section itself stays unloaded)
import './index'

const dataOf = (s: ParasiteState) => ({
  world: s.world,
  config: s.config,
  objective: s.objective,
  progress: s.progress,
  seed: s.seed,
  accumulator: s.accumulator,
  campaign: s.campaign,
})

function play(frames: number) {
  for (let i = 0; i < frames; i++) useParasiteStore.getState().tick(0.1)
}

beforeEach(() => {
  clearPendingSections()
  useTimeStore.getState().setSpeed(3)
  useTimeStore.getState().play()
  useParasiteStore.getState().reset()
})

describe('the parasite part of a snapshot', () => {
  // Order matters in this file: the first test runs before `persist.ts` (the lazy chunk's
  // module) is imported, i.e. before the section is registered.
  it('is held while its chunk is not loaded, written back unchanged, and applied when it registers', async () => {
    useParasiteStore.getState().setStress({ alkaline: 0.6 })
    play(40)
    useParasiteStore.getState().fireAbility('rop16')
    play(20)
    const saved = dataOf(useParasiteStore.getState())
    const raw = encode(saved)

    const file = JSON.parse(serializeSnapshot(toSnapshot())) as { sections: Record<string, unknown> }
    expect(file.sections['parasite']).toBeUndefined() // not registered yet: nothing to capture
    file.sections['parasite'] = raw

    useParasiteStore.getState().reroll()
    applySnapshot(readSnapshot(JSON.stringify(file)))
    expect(pendingSection('parasite')).toEqual(raw)
    // an autosave now still carries it
    expect(toSnapshot().sections['parasite']).toEqual(raw)
    // the store is untouched until the chunk loads…
    expect(useParasiteStore.getState().seed).not.toBe(saved.seed)

    await import('./persist') // …which registers the section and applies the held part
    expect(pendingSection('parasite')).toBeUndefined()
    expect(dataOf(useParasiteStore.getState())).toEqual(saved)
  })

  it('round-trips bit-identically once registered', async () => {
    await import('./persist')
    useParasiteStore.getState().setObjective('amygdalaGarden')
    useParasiteStore.getState().setStress({ starvation: 0.5 })
    play(60)
    const saved = dataOf(useParasiteStore.getState())
    const text = serializeSnapshot(toSnapshot())
    useParasiteStore.getState().reroll()
    play(10)
    applySnapshot(readSnapshot(text))
    expect(dataOf(useParasiteStore.getState())).toEqual(saved)

    // and plays on exactly as the original
    play(30)
    const a = dataOf(useParasiteStore.getState())
    applySnapshot(readSnapshot(text))
    play(30)
    expect(dataOf(useParasiteStore.getState())).toEqual(a)
  })

  it('refuses a damaged world and leaves every store as it was', async () => {
    await import('./persist')
    play(20)
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as { sections: { parasite: { world: { host: { health: unknown } } } } }
    file.sections.parasite.world.host.health = 'well'
    const before = useParasiteStore.getState()
    expect(() => applySnapshot(readSnapshot(JSON.stringify(file)))).toThrow(/parasite\.world\.host\.health/)
    expect(useParasiteStore.getState()).toBe(before)
  })
})
