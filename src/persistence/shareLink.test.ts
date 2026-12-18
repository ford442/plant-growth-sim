import { beforeEach, describe, expect, it } from 'vitest'
import { useSimStore, type SimState } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import {
  buildShareParam,
  currentRecipe,
  deflate,
  inflate,
  readShareParam,
  replayRecipe,
  shareUrl,
  SHARE_PARAM_LIMIT,
} from './shareLink'
import { SnapshotError, toSnapshot } from './snapshot'
import { bytesToBase64Url } from './codec'
import { focusSeed } from '../simulation/plot'
import { stageOf } from '../simulation/LSystemMorph'
import { STEPS_PER_DAY } from '../simulation/plantSession'

const sim = () => useSimStore.getState()

/** Plant-store data without actions and without the part-step (a frame artefact the link does not carry). */
function plantOf(s: SimState) {
  const data = Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== 'function')) as Partial<SimState>
  delete data.clockAccumulator
  return data
}

function run(frames: number) {
  for (let i = 0; i < frames; i++) sim().tick(0.1)
}

beforeEach(() => {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(3)
  sim().setSoilProfile('loam')
  sim().setSpecies('sunflower')
  sim().reset()
})

describe('share links', () => {
  it('fall back to a recipe that replays to the sender’s bed, bit for bit', async () => {
    // a session with every kind of input, at awkward moments
    run(25)
    sim().setWeather({ temperature: 30 })
    sim().setWeather({ humidity: 0.3 }) // same step: one journal entry
    run(17)
    sim().setFocus('p4')
    sim().replantFocus('fern')
    run(9)
    sim().setSoilProfile('limestone')
    sim().setSpecies('rose')
    sim().setWeather({ precipitation: 4, light: 0.6 })
    run(33)
    sim().setFocus('p1')
    run(5)
    const sender = plantOf(sim())
    expect(sim().journal.events.filter((e) => e.kind === 'weather')).toHaveLength(2)

    const { param, kind } = await buildShareParam()
    expect(kind).toBe('recipe') // six soil slices never fit in a URL
    expect(param.length).toBeLessThanOrEqual(SHARE_PARAM_LIMIT)
    expect(shareUrl(param, { origin: 'https://x.test', pathname: '/app/' })).toBe(`https://x.test/app/?s=${param}`)

    // the receiver: a fresh profile
    sim().reset()
    run(3)
    const payload = await readShareParam(param)
    expect(payload.kind).toBe('recipe')
    if (payload.kind !== 'recipe') return
    const seen: number[] = []
    await replayRecipe(payload.recipe, { onProgress: (p) => seen.push(p.done), yieldToHost: async () => {} })

    expect(plantOf(sim())).toEqual(sender)
    // the focused plant: same seed, same stage (so the same leaves)
    expect(focusSeed(sim())).toBe(focusSeed(sender as SimState))
    expect(stageOf(sim().lsystemProgress)).toBe(stageOf(sender.lsystemProgress!))
    expect(seen[seen.length - 1]).toBe(sender.steps)
    expect(seen.length).toBeGreaterThan(2) // it reported progress along the way
  })

  it('carry the full snapshot when it fits', async () => {
    const tiny = { ...toSnapshot(), sections: { plant: null, gem: null } }
    const { param, kind } = await buildShareParam(tiny, currentRecipe(), 1e9)
    expect(kind).toBe('full')
    expect(param.startsWith('f.')).toBe(true)
  })

  it('reject damaged, foreign and oversized links', async () => {
    await expect(readShareParam('hello')).rejects.toBeInstanceOf(SnapshotError)
    await expect(readShareParam('r.!!!')).rejects.toBeInstanceOf(SnapshotError)
    await expect(readShareParam('r.' + bytesToBase64Url(new Uint8Array([1, 2, 3, 4, 5])))).rejects.toBeInstanceOf(SnapshotError)
    await expect(readShareParam('r.' + bytesToBase64Url(await deflate('{"format":"nope"}')))).rejects.toBeInstanceOf(SnapshotError)
    // a recipe that asks for a century of replay
    const long = { ...currentRecipe(), steps: 100 * 365 * STEPS_PER_DAY }
    await expect(readShareParam('r.' + bytesToBase64Url(await deflate(JSON.stringify(long))))).rejects.toThrow(/link\.steps/)
    // a decompression bomb stops at the cap
    await expect(inflate(await deflate('x'.repeat(5000)), 1000)).rejects.toThrow(/more than a save/)
  })
})
