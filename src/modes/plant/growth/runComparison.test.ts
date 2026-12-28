/** The comparison through the stores: the run it grows, and when it stops being about the one on screen. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NO_OFFSETS } from '../../../simulation/climate'
import { replayPlant } from '../../../simulation/plantSession'
import { variantJournal } from '../../../simulation/variant'
import { appliesTo, useComparisonStore } from '../../../stores/comparisonStore'
import { useSessionStore } from '../../../stores/sessionStore'
import { snapshotOf, useSimStore } from '../../../stores/simStore'
import { useTimeStore } from '../../../stores/timeStore'
import { useToastStore } from '../../../stores/toastStore'
import { changeText, compareInputs } from './compareInputs'
import { followedRun, runComparison } from './runComparison'

const sim = () => useSimStore.getState()
const comparison = () => useComparisonStore.getState().comparison
const run = (frames: number) => {
  for (let i = 0; i < frames; i++) sim().tick(0.1)
}
const atOnce = { yieldToHost: async () => {} }

beforeEach(() => {
  useComparisonStore.setState({ comparison: null, growing: null })
  useTimeStore.getState().setSpeed(3)
  sim().setClimate({ manual: true, preset: 'temperate', offsets: NO_OFFSETS })
  sim().setWeather({ temperature: 22, humidity: 0.6, light: 0.85, precipitation: 2, wind: 1 })
  sim().setSoilProfile('loam')
  sim().setSpecies('sunflower')
  sim().reset()
})
afterEach(() => sim().reset())

describe('growing a run to compare with', () => {
  it('with nothing changed is the live garden bit for bit, inputs, shared soil and all', () => {
    sim().startSeasons()
    run(6)
    sim().setClimate({ offsets: { ...NO_OFFSETS, precipitation: 1.5 } })
    run(4)
    sim().setFocus('p2')
    run(5)
    const s = sim()
    const journal = variantJournal(followedRun(s), { input: 'climate', preset: 'temperate' })
    expect(replayPlant(journal, s.steps)).toEqual(snapshotOf(s))
  })

  it('ends on the step the live run is at, follows the same plant and leaves the live run alone', async () => {
    run(20)
    sim().setFocus('p3')
    run(25)
    const before = snapshotOf(sim())
    await runComparison({ input: 'weather', key: 'temperature', value: 9 }, atOnce)
    expect(snapshotOf(sim())).toEqual(before)
    const c = comparison()!
    expect(c).toMatchObject({ id: 'p3', steps: before.steps })
    expect(c.history.map((h) => [h.day, h.id])).toEqual(before.history.map((h) => [h.day, h.id]))
    expect(c.history.at(-1)!.height).toBeLessThan(before.history.at(-1)!.height)
    expect(useTimeStore.getState().isPlaying).toBe(true)
    expect(useSessionStore.getState().replay).toBeNull()
  })

  it('stands while the run goes on, whatever is done to it next, and falls with the run', async () => {
    run(20)
    await runComparison({ input: 'soil', soilProfile: 'volcanic' }, atOnce)
    const c = comparison()!
    expect(appliesTo(c, sim())).toBe(true)
    run(5)
    sim().setWeather({ light: 0.3 })
    run(5)
    expect(appliesTo(c, sim())).toBe(true)
    sim().reset()
    expect(appliesTo(c, sim())).toBe(false)
    sim().setWeather({ light: 0.9 }) // a different start
    run(30)
    expect(appliesTo(c, sim())).toBe(false)
  })

  it('says so when there is nothing to compare, and stays paused if it was', async () => {
    run(10)
    useTimeStore.getState().pause()
    const toasts = useToastStore.getState().toasts.length
    await runComparison({ input: 'species', species: 'sunflower' }, atOnce)
    expect(comparison()).toBeNull()
    expect(useToastStore.getState().toasts.length).toBe(toasts + 1)
    expect(useTimeStore.getState().isPlaying).toBe(false)
  })

  it('can be cancelled without a word', async () => {
    run(40)
    const toasts = useToastStore.getState().toasts.length
    await runComparison({ input: 'soil', soilProfile: 'limestone' }, { yieldToHost: async () => useComparisonStore.getState().growing?.abort() })
    expect(comparison()).toBeNull()
    expect(useComparisonStore.getState().growing).toBeNull()
    expect(useToastStore.getState().toasts.length).toBe(toasts)
  })
})

describe('what can be changed', () => {
  it('is the climate and its offsets, or the sliders of hand-set weather, and every one has a name', () => {
    const hand = compareInputs(sim())
    expect(hand.map((i) => i.id)).toEqual(['soil', 'species', 'temperature', 'light', 'humidity', 'precipitation', 'wind'])
    sim().setClimate({ manual: false })
    const seasons = compareInputs(sim())
    expect(seasons.map((i) => i.id)).toEqual(['climate', 'soil', 'species', 'temperature', 'precipitation', 'light', 'humidity', 'wind'])
    for (const i of [...hand, ...seasons]) expect(changeText(i.now)).toMatch(/^\S.*: \S/)
    expect(changeText({ input: 'offset', key: 'temperature', value: 2 })).toBe('Warmer / colder: +2.0 °C')
  })
})
