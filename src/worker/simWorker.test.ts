/**
 * The plant session in a worker: `simStore` as its mirror, driven by the real clock driver, with
 * the real host behind a fake worker (`testing/fakeWorker.ts`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NO_OFFSETS } from '../simulation/climate'
import { frameLength, NO_WANTS, readFrame, SideTracker, writeFrame, type Wants } from './frame'
import { applyPlantEvent, stepSession, type PlantEvent } from '../simulation/plantSession'
import { syncFocus } from '../simulation/plot'
import { POPULATION_CAP } from '../simulation/ecosystem/population'
import { readGardenField, type GardenField } from '../simulation/ecosystem/overlay'
import { createVolume } from '../simulation/ecosystem/volume'
import { decode } from '../persistence/codec'
import { preparePlant } from '../persistence/plantData'
import { tickSimulations } from '../stores/clockDriver'
import { currentWants, setMirrored } from '../stores/simInterest'
import { mirrorUndo, newStroke, runOf, setPlantRemote, useSimStore, type PlantRun } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import { FakeWorker } from '../testing/fakeWorker'
import { SimClient, type SimClientOptions } from './simClient'
import { createSharedFrames, type SharedFrames } from './protocol'

const sim = () => useSimStore.getState()
const ALL: Wants = { tissue: true, field: null }

/** What the page is shown of a session: all of it but the parts that lag on purpose. */
function visible(run: PlantRun) {
  const { ecosystem, ...rest } = run
  const plot = syncFocus(run.plot, run.focusId, run) // (an input changes the top level; its slot follows a step later)
  return {
    ...rest,
    plot: plot.map((p) => (p.id === run.focusId ? p : { ...p, soil: null, tissue: null })),
    ecosystem: ecosystem && { ...ecosystem, fields: null },
  }
}

beforeEach(() => {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(3)
  sim().startSeasons()
})
afterEach(() => {
  setPlantRemote(null)
  setMirrored(false)
  sim().setClimate({ manual: true, preset: 'temperate', offsets: NO_OFFSETS })
  sim().setEcosystem(false)
  sim().reset()
})

describe('the frame', () => {
  it('carries a session across bit for bit, through every kind of change', () => {
    let truth: PlantRun = runOf(sim())
    let mirror = structuredClone(truth)
    const tracker = new SideTracker(truth)
    const buffer = new Float64Array(frameLength(POPULATION_CAP))
    const cross = () => {
      const side = structuredClone(tracker.next(truth, ALL, 0))
      buffer.fill(NaN) // whatever was in it before does not matter
      writeFrame(buffer, truth)
      mirror = readFrame(mirror, buffer, side)
      expect(visible(mirror)).toEqual(visible(truth))
      expect(mirror.soil).toBe(mirror.plot.find((p) => p.id === mirror.focusId)!.soil)
      expect(mirror.tissue).toBe(mirror.plot.find((p) => p.id === mirror.focusId)!.tissue)
    }
    const run = (steps: number) => {
      for (let i = 0; i < steps; i++) truth = stepSession(truth)
      cross()
    }
    const events: PlantEvent[] = [
      { kind: 'focus', id: 'p3' },
      { kind: 'species', species: 'rose' },
      { kind: 'replant', species: 'ivy' },
      { kind: 'soil', soilProfile: 'volcanic' },
      { kind: 'climate', settings: { manual: false, preset: 'tropical', offsets: { ...NO_OFFSETS, temperature: 2 } } },
      { kind: 'remove', id: 'p3' },
      { kind: 'sow', species: 'bamboo', x: -0.4, z: 4.6 },
      { kind: 'water', x: -0.4, z: 4.6, pours: 3 },
      { kind: 'weather', weather: { temperature: 12, humidity: 0.5, light: 0.4, precipitation: 2, wind: 3 } },
      { kind: 'ecosystem', on: false },
      { kind: 'ecosystem', on: true },
    ]
    run(3)
    run(50)
    for (const e of events) {
      truth = applyPlantEvent(truth, e)
      cross()
      run(1)
      run(7)
    }
  })

  it('takes in the plants that came up and forgets the ones that died', () => {
    let truth: PlantRun = runOf(sim())
    const eco = truth.ecosystem!
    const seedBank = Array.from({ length: 80 }, (_, n) => ({ n, species: 'sunflower' as const, seed: 77 + n, parent: 'p0', generation: 1, x: (n % 9) - 4, z: Math.floor(n / 9) - 4, day: 60 }))
    truth = { ...truth, ecosystem: { ...eco, seedBank }, plot: truth.plot.map((p) => (p.id === 'p2' ? { ...p, eco: { ...p.eco!, reserve: 0 } } : p)) }
    let mirror = structuredClone(truth)
    const tracker = new SideTracker(truth)
    const buffer = new Float64Array(frameLength(POPULATION_CAP))
    for (let day = 0; day < 60; day++) {
      for (let i = 0; i < 48; i++) truth = stepSession(truth, 1 / 48, { portraits: false })
      const side = structuredClone(tracker.next(truth, NO_WANTS, day))
      writeFrame(buffer, truth)
      mirror = readFrame(mirror, buffer, side)
    }
    expect(truth.ecosystem!.births).toBeGreaterThan(5)
    expect(mirror.plot.map((p) => p.id)).toEqual(truth.plot.map((p) => p.id))
    expect(mirror.plot.map((p) => p.id)).not.toContain('p2')
    expect(mirror.plot.map(({ height, eco: e }) => [height, e])).toEqual(truth.plot.map(({ height, eco: e }) => [height, e]))
    expect(mirror.ecosystem!.census).toEqual(truth.ecosystem!.census)
    expect(mirror.history).toEqual(truth.history)
  })

  it('leaves alone what has not moved, so the page does not redraw it', () => {
    sim().setClimate({ manual: true })
    const truth = runOf(sim())
    const mirror = structuredClone(truth)
    const tracker = new SideTracker(truth)
    const buffer = new Float64Array(frameLength(POPULATION_CAP))
    const next = stepSession(truth)
    writeFrame(buffer, { ...next, journal: truth.journal, clockAccumulator: 0 })
    const after = readFrame(mirror, buffer, tracker.next({ ...next, journal: truth.journal, clockAccumulator: 0 }, NO_WANTS, 0))
    for (const k of ['weather', 'climate', 'history', 'journal', 'phenology'] as const) expect(after[k]).toBe(mirror[k])
  })
})

// ---------------------------------------------------------------------------

const onReady = vi.fn()
const onFail = vi.fn()
async function attach(over: Partial<SimClientOptions> = {}) {
  onReady.mockReset()
  onFail.mockReset()
  const port = new FakeWorker()
  const client = new SimClient(port, {
    soil: 'js',
    gpu: false,
    shared: null,
    current: () => runOf(sim()),
    show: (run) => useSimStore.setState(run),
    wants: currentWants,
    onField: () => {},
    onUndo: mirrorUndo,
    onReady,
    onSoil: () => {},
    onFail,
    ...over,
  })
  setPlantRemote(client)
  await port.idle()
  return { port, client }
}
/** `n` animation frames, the worker answering between them. */
async function frames(n: number, port: FakeWorker, dt = 0.1) {
  for (let i = 0; i < n; i++) {
    tickSimulations(dt)
    await port.idle()
  }
}

describe('the store on a worker', () => {
  for (const [name, shared] of [
    ['transferred', () => null],
    ['shared', () => createSharedFrames(frameLength(POPULATION_CAP))],
  ] as [string, () => SharedFrames | null][]) {
    it(`mirrors the very session the page would have run itself (${name} frames)`, async () => {
      const start = runOf(sim())
      const ticks = 12
      const { port } = await attach({ shared: shared(), wants: () => ALL })
      expect(onReady).toHaveBeenCalledWith('js')
      await frames(ticks, port)
      tickSimulations(0) // the last answer is shown one frame later
      const there = runOf(sim())

      setPlantRemote(null)
      sim().load(start)
      for (let i = 0; i < ticks; i++) sim().tick(0.1)
      expect(visible(there)).toEqual(visible(runOf(sim())))
      expect(there.steps).toBeGreaterThan(100)
      // the frames came the way they were meant to
      const data = port.received.filter((m) => m.type === 'frame').map((m) => m.data)
      expect(data.every((d) => (name === 'shared' ? d === 0 || d === 1 : d instanceof ArrayBuffer))).toBe(true)
    })
  }

  it('has one tick out at a time, however slow the worker is, and says nothing while paused', async () => {
    const { port } = await attach()
    const ticks = () => port.sent.filter((t) => t === 'tick').length
    for (let i = 0; i < 5; i++) tickSimulations(0.016)
    expect(ticks()).toBe(1)
    await port.idle()
    tickSimulations(0.016)
    expect(ticks()).toBe(2)
    await port.idle()
    // the time of the frames in between was not lost: 4 × 16 ms at 3 d/s are 9 steps
    await frames(1, port, 0)
    expect(sim().steps).toBe(Math.floor((0.016 * 6 * 3) / (1 / 48)))

    useTimeStore.getState().pause()
    await frames(3, port)
    const [then, steps] = [ticks(), sim().steps]
    await frames(20, port)
    expect(ticks()).toBe(then)
    expect(sim().steps).toBe(steps)
  })

  it('shows an input at once and never flickers back', async () => {
    const { port } = await attach()
    await frames(3, port)
    tickSimulations(0.1) // the worker is stepping…
    sim().setFocus('p4') // …when the input is made
    sim().replantFocus('oak')
    const shown = () => [sim().focusId, sim().species, sim().plot.find((p) => p.id === 'p4')!.species]
    expect(shown()).toEqual(['p4', 'oak', 'oak'])
    const seen = new Set<string>()
    const stop = useSimStore.subscribe(() => void seen.add(shown().join()))
    await frames(5, port)
    stop()
    expect([...seen]).toEqual(['p4,oak,oak'])
    // the journal has the steps the worker applied them at
    expect(sim().journal.events.map((e) => e.kind)).toEqual(['focus', 'replant'])
    expect(sim().journal.events[0].step).toBeGreaterThan(0)
    expect(sim().journal.events.every((e) => e.step <= sim().steps)).toBe(true)
  })

  it('answers an input while paused', async () => {
    const { port } = await attach()
    await frames(2, port)
    useTimeStore.getState().pause()
    await frames(2, port)
    sim().setWeather({ temperature: 31 })
    await frames(2, port)
    expect(sim().weather.temperature).toBe(31)
    expect(sim().climate.manual).toBe(true)
    expect(sim().journal.events.at(-1)).toMatchObject({ kind: 'weather', step: sim().steps })
  })

  it('waters the worker’s soil and not the page’s, whose copy lags, and sends the new one at once', async () => {
    const onField = vi.fn()
    const { port } = await attach({ onField, wants: () => ({ tissue: false, field: 'water' }) })
    await frames(3, port)
    useTimeStore.getState().pause()
    await frames(3, port)
    const { fields } = sim().ecosystem!
    const was = fields.water.slice()
    onField.mockClear()
    sim().waterPatch(1, 1, newStroke(), 3)
    expect(sim().ecosystem!.fields.water).toEqual(was)
    expect(sim().journal.events.at(-1)).toMatchObject({ kind: 'water', pours: 3 })
    await frames(3, port)
    expect(onField).toHaveBeenCalled()
    expect(sim().journal.events.filter((e) => e.kind === 'water')).toEqual([{ kind: 'water', x: 1, z: 1, pours: 3, step: sim().steps }])
  })

  it('sends the ground only the top layer', async () => {
    const onField = vi.fn()
    const { port } = await attach({ onField, wants: () => ({ tissue: false, field: 'surface' }) })
    await frames(3, port)
    expect(onField).toHaveBeenCalled()
    const field = onField.mock.calls.at(-1)![0] as GardenField
    expect(field.cells).toHaveLength(field.grid.nx * field.grid.nz)
    // the first layer of what the garden view would get
    const eco = sim().ecosystem!
    const whole = { ...eco, fields: createVolume(eco.grid, sim().soilProfile, eco.seed) }
    const surface = readGardenField(whole, sim().soilProfile, 'surface').cells
    expect(surface).toEqual(readGardenField(whole, sim().soilProfile, 'water').cells.slice(0, surface.length))
  })

  it('does by hand in the worker what the page would have done, and takes it back', async () => {
    const start = runOf(sim())
    const garden = () => {
      sim().sowPlant('oak', -0.35, 4.62)
      sim().waterPatch(-0.35, 4.62, newStroke(), 4)
      sim().removePlant('p2')
    }
    const { port } = await attach({ wants: () => ALL })
    await frames(2, port)
    useTimeStore.getState().pause()
    await frames(3, port)
    const step = sim().steps
    const before = visible(runOf(sim()))
    garden()
    // the sown plant is on the page at once
    expect(sim().plot.at(-1)).toMatchObject({ species: 'oak', x: -0.35 })
    await frames(3, port)
    expect(sim().undoable).toEqual({ kind: 'remove', step })
    useTimeStore.getState().play()
    await frames(6, port)
    useTimeStore.getState().pause()
    await frames(3, port)
    const there = runOf(sim())
    expect(there.steps).toBeGreaterThan(step)

    for (const kind of ['remove', 'water', 'sow']) {
      expect(sim().undoable).toEqual({ kind, step })
      sim().undo()
      await frames(3, port)
    }
    expect(sim().undoable).toBeNull()
    expect(sim().steps).toBe(step)
    expect(visible(runOf(sim()))).toEqual(before)

    setPlantRemote(null)
    useTimeStore.getState().play()
    sim().load(start)
    while (sim().steps < step) sim().tick(1 / 48 / 3 + 1e-9)
    expect(sim().steps).toBe(step)
    garden()
    while (sim().steps < there.steps) sim().tick(1 / 48 / 3 + 1e-9)
    const seen = (run: PlantRun) => ({ ...visible(run), clockAccumulator: 0 })
    expect(seen(there)).toEqual(seen(runOf(sim())))
  })

  it('says which day each undo went back to, however fast they come', async () => {
    const { port } = await attach()
    useTimeStore.getState().pause()
    await frames(3, port)
    const at: number[] = []
    for (const x of [-0.35, 0.9]) {
      sim().sowPlant('oak', x, 4.6)
      await frames(3, port)
      at.push(sim().steps)
      useTimeStore.getState().play()
      await frames(6, port)
      useTimeStore.getState().pause()
      await frames(3, port)
    }
    expect(at[1]).toBeGreaterThan(at[0])
    const back: number[] = []
    for (let i = 0; i < 3; i++) sim().undo((step) => back.push(step)) // one more than there is to undo
    expect(back).toEqual([])
    await frames(3, port)
    expect(back).toEqual([at[1], at[0]])
    expect(sim().steps).toBe(at[0])
  })

  it('keeps an input made while an undo is on its way', async () => {
    const { port } = await attach()
    useTimeStore.getState().pause()
    await frames(3, port)
    const first = sim().focusId
    sim().sowPlant('oak', -0.35, 4.6)
    sim().setFocus('p2')
    await frames(3, port)
    sim().undo()
    sim().setFocus('p2') // no change to what the page shows, but one to what the worker goes back to
    await frames(3, port)
    expect(sim().focusId).toBe('p2')
    expect(sim().journal.events).toEqual([{ step: expect.any(Number), kind: 'focus', id: 'p2' }])
    sim().setFocus('p2') // nothing is on its way any more
    await frames(3, port)
    expect(sim().journal.events).toHaveLength(1)
    expect(first).not.toBe('p2')
  })

  it('goes over to a loaded session, and forgets what was under way for the old one', async () => {
    const { port } = await attach()
    await frames(10, port)
    expect(sim().time).toBeGreaterThan(2)
    tickSimulations(0.1)
    sim().reset()
    expect(sim().time).toBe(0)
    await frames(3, port)
    expect(sim().time).toBeLessThan(1)
    expect(sim().time).toBeGreaterThan(0)
  })

  it('hands over the whole session when it is asked to', async () => {
    const start = runOf(sim())
    const { port, client } = await attach()
    await frames(10, port)
    await client.pull()
    const pulled = runOf(sim())
    const text = await client.save()
    setPlantRemote(null)
    sim().load(start)
    for (let i = 0; i < 10; i++) sim().tick(0.1)
    expect(pulled).toEqual(runOf(sim())) // every slice, tissue and the soil volume too
    const saved = preparePlant(decode(JSON.parse(text!), 'plant'))
    expect(saved.ecosystem!.fields.water).toEqual(pulled.ecosystem!.fields.water)
    expect(saved.plot).toEqual(pulled.plot)
  })

  it('re-grows a share link without touching the session', async () => {
    const { port, client } = await attach()
    await frames(12, port)
    const { journal, steps } = sim()
    const done: number[] = []
    const run = await client.replay(journal, steps, (p) => done.push(p.done))
    expect(run.steps).toBe(steps)
    expect(visible(run).plot.map((p) => p.height)).toEqual(sim().plot.map((p) => p.height))
    expect(done.length).toBeGreaterThan(1)
    const stop = new AbortController()
    const cancelled = client.replay(journal, steps * 100, () => stop.abort(), stop.signal)
    await expect(cancelled).rejects.toThrow('cancelled')
  })

  it('reports a worker that dies, with the last session it saved', async () => {
    const { port, client } = await attach()
    await frames(5, port)
    await client.save()
    await frames(5, port)
    port.crash('out of memory')
    expect(port.terminated).toBe(true)
    expect(onFail).toHaveBeenCalledTimes(1)
    const [message, saved] = onFail.mock.calls[0] as [string, string]
    expect(message).toBe('out of memory')
    expect(preparePlant(decode(JSON.parse(saved), 'plant')).steps).toBeGreaterThan(20)
    // and the page goes on by itself
    setPlantRemote(null)
    const { steps } = sim()
    tickSimulations(0.1)
    expect(sim().steps).toBeGreaterThan(steps)
  })

  it('waits for the worker before it lets time run', async () => {
    const port = new FakeWorker()
    const client = new SimClient(port, { soil: 'js', gpu: false, shared: null, current: () => runOf(sim()), show: (run) => useSimStore.setState(run), wants: currentWants, onField: () => {}, onUndo: mirrorUndo, onReady, onSoil: () => {}, onFail })
    setPlantRemote(client)
    tickSimulations(0.1)
    expect(sim().steps).toBe(0)
    sim().setFocus('p2') // …but an input is not lost
    await port.idle()
    await frames(3, port)
    expect(sim().focusId).toBe('p2')
    expect(sim().steps).toBeGreaterThan(0)
  })
})
