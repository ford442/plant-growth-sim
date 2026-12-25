/** The climate through the store: its inputs, the save file and share links. */
import { beforeEach, describe, expect, it } from 'vitest'
import { MANUAL_CLIMATE, NO_OFFSETS, START_DAY, climateWeather } from '../simulation/climate'
import { IN_LEAF } from '../simulation/phenology'
import { useSimStore, type SimState } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import { buildShareParam, readShareParam, replayRecipe } from './shareLink'
import { applySnapshot, readSnapshot, serializeSnapshot, SnapshotError, toSnapshot } from './snapshot'

const sim = () => useSimStore.getState()

function plantOf(s: SimState = sim()) {
  const data = Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== 'function')) as Partial<SimState>
  delete data.clockAccumulator
  // the last step's uptake is a picture of it, not state: it is not saved
  if (data.ecosystem) data.ecosystem = { ...data.ecosystem, fields: { ...data.ecosystem.fields, uptake: new Float32Array() } }
  return data
}
const run = (frames: number) => {
  for (let i = 0; i < frames; i++) sim().tick(0.1)
}
const oak = () => sim().plot.find((p) => p.species === 'oak')!

beforeEach(() => {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(3)
  sim().setSoilProfile('loam')
  sim().setSpecies('sunflower')
  sim().setClimate({ manual: true, preset: 'temperate', offsets: NO_OFFSETS })
  sim().setEcosystem(false)
  sim().reset()
})

describe('the store’s climate', () => {
  it('is manual until a session is started with seasons', () => {
    expect(sim().climate).toEqual(MANUAL_CLIMATE)
    run(5)
    expect(sim().climate.day).toBe(START_DAY)
    expect(sim().phenology).toBe(IN_LEAF)
    sim().startSeasons()
    expect(sim().climate.manual).toBe(false)
    expect(sim().time).toBe(0)
    expect(oak().phenology.stage).toBe('dormant')
    run(5)
    expect(sim().climate.day).toBeCloseTo(START_DAY + sim().time, 9)
    expect(sim().weather).toEqual(climateWeather(sim().climate))
  })

  it('stands aside for the sliders: weather set by hand switches to manual and puts the bed in leaf', () => {
    sim().startSeasons()
    run(10)
    const { day } = sim().climate
    sim().setWeather({ temperature: 30 })
    expect(sim().climate.manual).toBe(true)
    expect(sim().weather.temperature).toBe(30)
    for (const p of sim().plot) expect(p.phenology).toEqual(IN_LEAF)
    run(10)
    expect(sim().climate.day).toBe(day)
    expect(sim().weather.temperature).toBe(30)
    // and back: the same date, with a new year ahead of every plant
    sim().setClimate({ manual: false })
    expect(sim().climate.day).toBe(day)
    expect(oak().phenology.stage).toBe('dormant')
    expect(sim().weather).toEqual(climateWeather(sim().climate))
  })

  it('applies preset and offsets at once, without disturbing the plants', () => {
    sim().startSeasons()
    run(10)
    const before = sim().plot
    sim().setClimate({ offsets: { ...NO_OFFSETS, temperature: 4 } })
    expect(sim().plot).toBe(before)
    expect(sim().weather).toEqual(climateWeather(sim().climate))
    sim().setClimate({ preset: 'tropical' })
    expect(sim().weather.temperature).toBeGreaterThan(20)
    // one entry in the journal: both came before the same step
    expect(sim().journal.events.filter((e) => e.kind === 'climate')).toHaveLength(1)
    const { journal } = sim()
    sim().setClimate({ preset: 'tropical' }) // no change, nothing written down
    expect(sim().journal).toBe(journal)
  })

  it('restarts the year on reset and keeps the choice of climate', () => {
    sim().startSeasons()
    sim().setClimate({ preset: 'continental' })
    run(20)
    sim().reset()
    expect(sim().climate).toMatchObject({ manual: false, preset: 'continental', day: START_DAY })
    expect(sim().journal.events).toEqual([])
  })

  it('gives a changed species its own year', () => {
    sim().startSeasons()
    sim().setSpecies('oak')
    expect(sim().phenology.stage).toBe('dormant')
    sim().setSpecies('ivy')
    expect(sim().phenology.stage).toBe('vegetative')
  })
})

describe('saving', () => {
  it('round-trips a session with a climate bit for bit, and it grows on the same', () => {
    sim().startSeasons()
    run(30)
    const text = serializeSnapshot(toSnapshot())
    const saved = plantOf()
    run(20)
    const later = plantOf()
    sim().reset()
    applySnapshot(readSnapshot(text))
    expect(plantOf()).toEqual(saved)
    run(20)
    expect(plantOf()).toEqual(later)
  })

  it('opens a save from before the seasons as it was: weather by hand, everything in leaf', () => {
    run(30)
    const now = plantOf()
    const file = JSON.parse(serializeSnapshot(toSnapshot()))
    const { plant } = file.sections
    const tissues = [plant.tissue, ...plant.plot.map((p: { tissue: object }) => p.tissue)].filter((t) => typeof t === 'object')
    for (const o of [plant, plant.journal.origin]) delete o.climate
    for (const o of [plant, ...plant.plot, ...plant.history]) delete o.phenology
    for (const t of tissues) {
      delete t.calendar
      delete t.ringOffset
    }
    sim().startSeasons()
    applySnapshot(readSnapshot(JSON.stringify(file)))
    const { history, journal, ...rest } = plantOf()
    const { history: h, journal: j, ...expected } = now
    expect(rest).toEqual(expected)
    expect(history).toHaveLength(h!.length)
    expect(journal!.events).toEqual(j!.events)
    run(5) // and it still runs
    expect(sim().climate.manual).toBe(true)
  })

  it('refuses a climate that is not one', () => {
    sim().startSeasons()
    const text = serializeSnapshot(toSnapshot())
    for (const [key, value] of [['preset', 'martian'], ['day', -1], ['seed', 1.5], ['offsets', {}]] as const) {
      const file = JSON.parse(text)
      file.sections.plant.climate[key] = value
      expect(() => applySnapshot(readSnapshot(JSON.stringify(file)))).toThrow(SnapshotError)
    }
  })
})

describe('share links', () => {
  it('replay the climate and every change to it', async () => {
    sim().startSeasons()
    sim().setEcosystem(false) // (its replay is ecosystem.test.ts's; this one is about the weather)
    run(20)
    sim().setClimate({ preset: 'mediterranean', offsets: { ...NO_OFFSETS, precipitation: 2 } })
    run(20)
    sim().setWeather({ temperature: 25 })
    run(10)
    sim().setClimate({ manual: false })
    run(10)
    const sender = plantOf()
    const { param, kind } = await buildShareParam()
    expect(kind).toBe('recipe')
    const payload = await readShareParam(param)
    if (payload.kind !== 'recipe') throw new Error('expected a recipe')
    sim().reset()
    await replayRecipe(payload.recipe)
    expect(plantOf()).toEqual(sender)
  })
})
