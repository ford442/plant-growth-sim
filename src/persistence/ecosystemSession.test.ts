/** The ecosystem through the store: its inputs, the save file and share links. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { newStroke, runOf, useSimStore, type SimState } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import { NO_OFFSETS } from '../simulation/climate'
import { buildShareParam, readShareParam, regrow } from './shareLink'
import { capturePlant } from './plantData'
import { applySnapshot, readSnapshot, serializeSnapshot, SnapshotError, toSnapshot } from './snapshot'

const sim = () => useSimStore.getState()
const run = (frames: number) => {
  for (let i = 0; i < frames; i++) sim().tick(0.1)
}
/** The store's data, without the uptake picture (which is not saved). */
function dataOf(s: SimState = sim()) {
  const { ecosystem, ...data } = Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== 'function')) as SimState
  return { ...data, ecosystem: ecosystem && { ...ecosystem, fields: { water: ecosystem.fields.water, solute: ecosystem.fields.solute } } }
}

beforeEach(() => {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(3)
  sim().startSeasons()
})
afterEach(() => {
  sim().setClimate({ manual: true, preset: 'temperate', offsets: NO_OFFSETS })
  sim().setEcosystem(false)
  sim().reset()
})

describe('the store’s ecosystem', () => {
  it('comes with a new session, survives a reset and can be turned off', () => {
    expect(sim().ecosystem).not.toBeNull()
    expect(sim().journal.origin.ecosystem).toBe(true)
    sim().reset()
    expect(sim().ecosystem).not.toBeNull()
    sim().setEcosystem(false)
    expect(sim().ecosystem).toBeNull()
    expect(sim().journal.events).toEqual([{ kind: 'ecosystem', on: false, step: 0 }])
    sim().reset()
    expect(sim().ecosystem).toBeNull()
  })

  it('loses the plant that is felled, and never the last one', () => {
    sim().removePlant('p0')
    expect(sim().plot.map((p) => p.id)).not.toContain('p0')
    expect(sim().focusId).not.toBe('p0')
    expect(sim().species).toBe(sim().plot.find((p) => p.id === sim().focusId)!.species)
    for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) sim().removePlant(id)
    expect(sim().plot).toHaveLength(1)
  })
})

describe('saving an ecosystem', () => {
  it('round-trips bit for bit, small enough for localStorage, and lives on the same', () => {
    run(12)
    sim().setFocus('p3')
    run(12)
    const text = serializeSnapshot(toSnapshot())
    // (a browser gives an origin about 5 million characters)
    expect(text.length).toBeLessThan(2_600_000)
    const saved = dataOf()
    run(8)
    const later = dataOf()
    sim().setEcosystem(false)
    sim().reset()
    applySnapshot(readSnapshot(text))
    expect(dataOf()).toEqual(saved)
    run(8)
    expect(dataOf()).toEqual(later)
  })

  it('writes a slice nobody has looked at as its seed', () => {
    const slices = capturePlant(runOf(sim())).plot.map((p) => 'fresh' in p.soil)
    expect(slices.filter(Boolean).length).toBeGreaterThanOrEqual(5)
  })

  it('refuses an ecosystem that is not one', () => {
    const text = serializeSnapshot(toSnapshot())
    const before = sim()
    const edits: ((plant: Record<string, never> & { ecosystem: { grid?: unknown; fields?: unknown; seedBank?: unknown; tick?: unknown }; plot: { eco?: unknown }[] }) => void)[] = [
      (p) => (p.ecosystem.grid = { nx: 63, nz: 64, nk: 32 }),
      (p) => (p.ecosystem.grid = { nx: 32, nz: 64, nk: 32 }), // the fields are for another grid
      (p) => (p.ecosystem.fields = { water: { $f32: 'AAAA' }, solute: { $f32: '' } }),
      (p) => (p.ecosystem.seedBank = [{ species: 'triffid' }]),
      (p) => (p.ecosystem.tick = 1e9),
      (p) => delete p.plot[2].eco,
    ]
    for (const edit of edits) {
      const file = JSON.parse(text)
      edit(file.sections.plant)
      expect(() => applySnapshot(readSnapshot(JSON.stringify(file)))).toThrow(SnapshotError)
    }
    expect(sim()).toBe(before)
  })

  it('goes into a share link as its inputs', async () => {
    sim().removePlant('p4')
    const { param, kind } = await buildShareParam()
    expect(kind).toBe('recipe')
    const payload = await readShareParam(param)
    if (payload.kind !== 'recipe') throw new Error('expected a recipe')
    expect(payload.recipe.journal).toEqual(sim().journal)
    expect(payload.recipe.journal.origin.ecosystem).toBe(true)
  })

  it('grows a garden made by hand again from its link, bit for bit', async () => {
    run(3)
    sim().sowPlant('oak', -0.35, 4.62)
    sim().sowPlant('ivy', 4.4, -1.27)
    const can = newStroke()
    for (let i = 0; i < 6; i++) {
      sim().waterPatch(-0.35, 4.62, can)
      run(2)
    }
    sim().waterPatch(4.4, -1.27, newStroke(), 5)
    sim().removePlant('p2')
    run(4)
    // taken back: neither the felling nor the days after it may be in the link
    sim().removePlant('p3')
    run(3)
    sim().undo()
    run(5)
    const { param, kind } = await buildShareParam()
    expect(kind).toBe('recipe')
    const payload = await readShareParam(param)
    if (payload.kind !== 'recipe') throw new Error('expected a recipe')
    expect(payload.recipe.journal.events.map((e) => e.kind)).toEqual(expect.arrayContaining(['sow', 'water', 'remove']))
    expect(payload.recipe.journal.events.filter((e) => e.kind === 'remove')).toHaveLength(1)
    const grown = await regrow(payload.recipe.journal, payload.recipe.steps)
    const { ecosystem, plot } = grown
    expect(plot.map((p) => p.id)).toEqual(expect.arrayContaining(['p3', 'p6', 'p7']))
    expect(plot).toEqual(sim().plot)
    expect(ecosystem!.fields.water).toEqual(sim().ecosystem!.fields.water)
    expect(ecosystem!.fields.solute).toEqual(sim().ecosystem!.fields.solute)
    expect({ ...grown, clockAccumulator: 0, ecosystem: null }).toEqual({ ...runOf(sim()), clockAccumulator: 0, ecosystem: null })
  })

  it('refuses a sowing or a watering that is not one', () => {
    sim().sowPlant('fern', 0.4, 4.6)
    sim().waterPatch(0.4, 4.6, newStroke(), 3)
    const text = serializeSnapshot(toSnapshot())
    const events = (file: { sections: { plant: { journal: { events: Record<string, unknown>[] } } } }) => file.sections.plant.journal.events
    expect(() => applySnapshot(readSnapshot(text))).not.toThrow()
    for (const bad of [{ species: 'triffid' }, { x: null }, { pours: 0.5 }, { pours: -1 }, { z: 'here' }]) {
      const file = JSON.parse(text)
      for (const e of events(file)) for (const [k, v] of Object.entries(bad)) if (k in e) e[k] = v
      expect(() => applySnapshot(readSnapshot(JSON.stringify(file))), JSON.stringify(bad)).toThrow(SnapshotError)
    }
  })
})

describe('undo', () => {
  it('goes back to just before the last tool action, journal and all, and grows on as if it had not been', () => {
    run(6)
    const before = dataOf()
    sim().sowPlant('fern', 0.4, 4.6)
    expect(sim().undoable).toEqual({ kind: 'sow', step: before.steps })
    run(6)
    sim().setWeather({ wind: 3 })
    sim().undo()
    expect(sim().undoable).toBeNull()
    expect(dataOf()).toEqual(before)
    run(6)
    const without = dataOf()
    sim().reset()
    run(12)
    expect(sim().plot.map((p) => p.height)).toEqual(without.plot.map((p) => p.height))
  })

  it('takes back a whole held can at once, and nothing that is not a tool’s', () => {
    const { water } = sim().ecosystem!.fields
    const was = water.slice()
    const can = newStroke()
    for (let i = 0; i < 4; i++) sim().waterPatch(1, 1, can)
    expect(sim().journal.events).toEqual([{ kind: 'water', x: 1, z: 1, pours: 4, step: 0 }])
    expect(sim().ecosystem!.fields.water).not.toEqual(was)
    sim().setFocus('p2')
    sim().undo()
    expect(sim().ecosystem!.fields.water).toEqual(was)
    expect(sim().journal.events).toEqual([])
    sim().undo()
    expect(sim().journal.events).toEqual([])
  })

  it('has nothing to go back to in another session', () => {
    sim().removePlant('p1')
    expect(sim().undoable).not.toBeNull()
    sim().reset()
    expect(sim().undoable).toBeNull()
    sim().removePlant('p1')
    applySnapshot(readSnapshot(serializeSnapshot(toSnapshot())))
    expect(sim().undoable).toBeNull()
  })
})
