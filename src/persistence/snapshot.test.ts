import { beforeEach, describe, expect, it } from 'vitest'
import { snapshotOf, useSimStore, type SimState } from '../stores/simStore'
import { NEW_DAY, STEPS_PER_DAY, stepSession } from '../simulation/plantSession'
import { useGemStore, type GemState } from '../stores/gemStore'
import { useModeStore } from '../stores/modeStore'
import { useTimeStore } from '../stores/timeStore'
import { useParasiteStore } from '../stores/parasiteStore'
import { DEFAULT_TUNING } from '../simulation/parasite/tuning'
import {
  applySnapshot,
  clearPendingSections,
  pendingSection,
  prepareSnapshot,
  readSnapshot,
  serializeSnapshot,
  SnapshotError,
  toSnapshot,
  SNAPSHOT_VERSION,
} from './snapshot'
import { migrate, type Migration, type SnapshotJson } from './migrations'
import { decode, encode } from './codec'

/** The store's data (its actions are functions and are not state). */
function dataOf<T extends object>(s: T): Partial<T> {
  return Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== 'function')) as Partial<T>
}

/** Run the shared clock for `frames` frames of 0.1 s. */
function run(frames: number) {
  for (let i = 0; i < frames; i++) {
    useSimStore.getState().tick(0.1)
    useGemStore.getState().tick(0.1)
  }
}

/** A session with some history: weather changes, a replant, a refocus, a soil change, days of growth and a crystal. */
function busySession() {
  const sim = useSimStore.getState()
  run(120)
  sim.setWeather({ temperature: 28, precipitation: 3 })
  run(60)
  useSimStore.getState().setFocus('p2')
  useSimStore.getState().replantFocus('oak')
  run(40)
  useSimStore.getState().setSoilProfile('volcanic')
  useSimStore.getState().setWeather({ light: 0.4, wind: 6 })
  useGemStore.getState().setGemstone('ruby')
  run(200)
}

beforeEach(() => {
  clearPendingSections()
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(3)
  useModeStore.setState({ mode: 'plant' })
  useSimStore.getState().reset()
  useSimStore.getState().setSoilProfile('loam')
  useSimStore.getState().setSpecies('sunflower')
  useSimStore.getState().reset()
  useGemStore.getState().setGemstone('quartz')
})

describe('save → load round trip', () => {
  it('gives bit-identical plant and gem store state', () => {
    busySession()
    const plant = dataOf<SimState>(useSimStore.getState())
    const gem = dataOf<GemState>(useGemStore.getState())
    const text = serializeSnapshot(toSnapshot())

    // a different session in the stores…
    useSimStore.getState().reset()
    useGemStore.getState().setGemstone('topaz')
    run(30)
    // …replaced by the saved one
    applySnapshot(readSnapshot(text))

    expect(dataOf(useSimStore.getState())).toEqual(plant)
    expect(dataOf(useGemStore.getState())).toEqual(gem)
    // the focused plant's tissue and soil are its slot's objects again
    const s = useSimStore.getState()
    const focus = s.plot.find((p) => p.id === s.focusId)!
    expect(s.soil).toBe(focus.soil)
    expect(s.tissue).toBe(focus.tissue)
  })

  it('then keeps growing exactly as the original would have', () => {
    busySession()
    const text = serializeSnapshot(toSnapshot())
    run(50)
    const expected = dataOf(useSimStore.getState())
    applySnapshot(readSnapshot(text))
    run(50)
    expect(dataOf(useSimStore.getState())).toEqual(expected)
  })

  it('restores mode, speed and play state', () => {
    useModeStore.setState({ mode: 'gem' })
    useTimeStore.getState().setSpeed(1.25)
    useTimeStore.getState().pause()
    const text = serializeSnapshot(toSnapshot())
    useModeStore.setState({ mode: 'plant' })
    useTimeStore.getState().setSpeed(0.5)
    useTimeStore.getState().play()
    applySnapshot(readSnapshot(text))
    expect(useModeStore.getState().mode).toBe('gem')
    expect(useTimeStore.getState().speed).toBe(1.25)
    expect(useTimeStore.getState().isPlaying).toBe(false)
  })

  it('writes no derived geometry, only state', () => {
    const snap = toSnapshot()
    const text = serializeSnapshot(snap)
    expect(text).not.toMatch(/matri|MorphedPlant|instance/i)
    expect(snap.version).toBe(SNAPSHOT_VERSION)
  })
})

describe('codec', () => {
  it('round-trips -0, NaN, ±Infinity and Float64Array bit for bit', () => {
    const v = { a: -0, b: NaN, c: Infinity, d: -Infinity, e: new Float64Array([0.1, -0, 1e-310, Number.MAX_VALUE]), f: [1 / 3] }
    const back = decode(JSON.parse(JSON.stringify(encode(v)))) as typeof v
    expect(Object.is(back.a, -0)).toBe(true)
    expect(back.b).toBeNaN()
    expect(back.c).toBe(Infinity)
    expect(back.d).toBe(-Infinity)
    expect(Object.is(back.e[1], -0)).toBe(true)
    expect([...back.e]).toEqual([...v.e])
    expect(back.f[0]).toBe(1 / 3)
  })

  it('never builds a prototype from a "__proto__" key', () => {
    const back = decode(JSON.parse('{"__proto__": {"polluted": true}}')) as Record<string, unknown>
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
    expect(Object.getPrototypeOf(back)).toBe(Object.prototype)
  })
})

describe('versions and migrations', () => {
  it('refuses a file from a newer version with a readable message', () => {
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as SnapshotJson
    file['version'] = SNAPSHOT_VERSION + 1
    expect(() => readSnapshot(JSON.stringify(file))).toThrow(
      new RegExp(`newer version.*v${SNAPSHOT_VERSION + 1}.*reads up to v${SNAPSHOT_VERSION}`),
    )
  })

  it('loads a current-version file through a deliberate next-version migration', () => {
    busySession()
    const expected = dataOf(useSimStore.getState())
    const current = serializeSnapshot(toSnapshot())
    const next = SNAPSHOT_VERSION + 1

    // A pretend next version: the plant section's `weather` moved under `climate`,
    // and the speed became "days per minute". Its reader undoes both before the
    // sections see it. This pins the *mechanism*, whatever the real version is.
    const toV2: Migration = (f) => {
      const sections = f['sections'] as { plant: { weather: unknown } }
      const { weather, ...plant } = sections.plant
      return {
        ...f,
        version: next,
        time: { ...(f['time'] as object), speed: (f['time'] as { speed: number }).speed * 60 },
        sections: { ...(f['sections'] as object), plant: { ...plant, climate: { weather } } },
      } as SnapshotJson
    }
    const fromV2 = (f: SnapshotJson): SnapshotJson => {
      const sections = f['sections'] as { plant: { climate: { weather: unknown } } }
      const { climate, ...plant } = sections.plant
      return {
        ...f,
        time: { ...(f['time'] as object), speed: (f['time'] as { speed: number }).speed / 60 },
        sections: { ...(f['sections'] as object), plant: { ...plant, weather: climate.weather } },
      } as SnapshotJson
    }
    const policy = { current: next, migrations: { [SNAPSHOT_VERSION]: toV2 } }
    const migrated = migrate(JSON.parse(current) as SnapshotJson, policy)
    expect(migrated['version']).toBe(next)
    expect((migrated['sections'] as { plant: object }).plant).toHaveProperty('climate')

    // the newer build reads it (here: undoes that layout again) and gets the same plant
    useSimStore.getState().reset()
    const snap = readSnapshot(JSON.stringify(fromV2(migrated)), { current: next, migrations: {} })
    applySnapshot(snap)
    expect(dataOf(useSimStore.getState())).toEqual(expected)
    expect(useTimeStore.getState().speed).toBe(3)
  })

  it('upgrades a v2 file: every plant gets its stomata', () => {
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as SnapshotJson
    const plant = (file['sections'] as Record<string, Record<string, unknown>>)['plant']
    const plot = plant['plot'] as Record<string, unknown>[]
    delete plant['stomata']
    for (const p of plot) delete p['stomata']
    file['version'] = 2
    expect(() => prepareSnapshot(readSnapshot(JSON.stringify(file), { current: 2, migrations: {} }))).toThrow(SnapshotError)

    const out = (migrate(file)['sections'] as Record<string, Record<string, unknown>>)['plant']
    expect(out['stomata']).toBe(0.5)
    expect((out['plot'] as Record<string, unknown>[]).map((p) => p['stomata'])).toEqual(plot.map(() => 0.5))
    expect(() => applySnapshot(readSnapshot(JSON.stringify(file)))).not.toThrow()
    expect(useSimStore.getState().stomata).toBe(0.5)
  })

  it('upgrades a v3 file: its days keep the plant and lose the midnight weather', () => {
    run(31)
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as SnapshotJson
    const plant = (file['sections'] as Record<string, Record<string, unknown>>)['plant']
    const history = plant['history'] as Record<string, unknown>[]
    expect(history.length).toBeGreaterThan(5)
    delete plant['today']
    for (const h of history) {
      delete h['growth']
      delete h['limiting']
      delete h['biomass']
      delete h['nutrientStatus']
      h['weather'] = { temperature: 9, humidity: 0.8, light: 0, precipitation: 0, wind: 1 }
    }
    file['version'] = 3
    expect(() => prepareSnapshot(readSnapshot(JSON.stringify(file), { current: 3, migrations: {} }))).toThrow(SnapshotError)

    applySnapshot(readSnapshot(JSON.stringify(file)))
    const s = useSimStore.getState()
    expect(s.history).toEqual(history.map((h) => ({ ...h, weather: null, growth: null, limiting: null, biomass: null, nutrientStatus: null })))
    // the day that was under way is counted from here
    expect(s.today).toEqual(NEW_DAY)
    expect(s.steps % STEPS_PER_DAY).toBeGreaterThan(0)
    while (useSimStore.getState().steps % STEPS_PER_DAY !== 0) useSimStore.setState(stepSession(snapshotOf(useSimStore.getState())))
    const last = useSimStore.getState().history.at(-1)!
    expect(last.growth).toBeGreaterThan(0)
    expect(last.weather).not.toBeNull()
  })

  it('upgrades a v4 file: its days say nothing of biomass and nutrition, the next one does', () => {
    run(31)
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as SnapshotJson
    const plant = (file['sections'] as Record<string, Record<string, unknown>>)['plant']
    const history = plant['history'] as Record<string, unknown>[]
    for (const h of history) {
      delete h['biomass']
      delete h['nutrientStatus']
    }
    file['version'] = 4
    expect(() => prepareSnapshot(readSnapshot(JSON.stringify(file), { current: 4, migrations: {} }))).toThrow(SnapshotError)

    applySnapshot(readSnapshot(JSON.stringify(file)))
    expect(useSimStore.getState().history).toEqual(history.map((h) => ({ ...h, biomass: null, nutrientStatus: null })))
    run(10)
    const s = useSimStore.getState()
    expect(s.history.length).toBeGreaterThan(history.length)
    expect(s.history.at(-1)!.biomass).toBeGreaterThan(0)
    expect(s.history.at(-1)!.nutrientStatus).toBeGreaterThan(0)
  })

  it('refuses a day that has had more steps than the clock', () => {
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as SnapshotJson
    const plant = (file['sections'] as Record<string, Record<string, unknown>>)['plant']
    ;(plant['today'] as { steps: number }).steps = ((plant['steps'] as number) % STEPS_PER_DAY) + 1
    expect(() => prepareSnapshot(readSnapshot(JSON.stringify(file)))).toThrow(/plant.today/)
  })

  it('upgrades a real v1 file: the behavioural layer’s fields get their defaults', async () => {
    // A v1 file is this build's file with **every** field issue #76 added taken
    // back out, which is what a save written before that change looks like:
    // `world.behaviour`, `config.behaviour`, `config.tuning.attractionDays` and
    // the campaign. Leaving any of them in would let the migration forget its
    // default and still pass — `attractionDays` is nested inside a tuning object
    // that otherwise reads fine, and is the easy one to miss.
    await import('../modes/parasite/persist') // register the section so there is one to capture
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as SnapshotJson
    const parasite = (file['sections'] as Record<string, Record<string, Record<string, unknown>>>)['parasite']
    expect(parasite).toBeDefined()
    delete parasite['world']['behaviour']
    delete parasite['config']['behaviour']
    delete (parasite['config']['tuning'] as Record<string, unknown>)['attractionDays']
    delete parasite['campaign']
    file['version'] = 1

    // Without the migration the section's guards refuse it, which is the point
    // of bumping the version: `readSnapshot` only reads and upgrades, so the
    // refusal comes from `prepareSnapshot`, before any store is touched.
    expect(() =>
      prepareSnapshot(readSnapshot(JSON.stringify(file), { current: 1, migrations: {} })),
    ).toThrow(SnapshotError)

    const migrated = migrate(JSON.parse(JSON.stringify(file)) as SnapshotJson)
    expect(migrated['version']).toBe(SNAPSHOT_VERSION)
    const out = (migrated['sections'] as Record<string, Record<string, Record<string, unknown>>>)['parasite']
    expect(out['world']['behaviour']).toBeNull()
    expect(out['config']['behaviour']).toBe(false)
    expect(out['campaign']).toEqual({ stage: 0, cleared: [] })
    // the nested default, and the four values the save already had are untouched
    const tuning = out['config']['tuning'] as Record<string, unknown>
    expect(tuning['attractionDays']).toBe(60)
    expect(tuning['latentTarget']).toBe(DEFAULT_TUNING.latentTarget)
    expect(tuning['holdDays']).toBe(DEFAULT_TUNING.holdDays)

    // and the upgraded file loads for real, through the ordinary reader
    expect(() => applySnapshot(readSnapshot(JSON.stringify(file)))).not.toThrow()
    expect(useParasiteStore.getState().world.behaviour).toBeNull()
    expect(useParasiteStore.getState().config.behaviour).toBe(false)
    expect(useParasiteStore.getState().config.tuning.attractionDays).toBe(60)
  })

  it('refuses a version with no upgrade path', () => {
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as SnapshotJson
    expect(() =>
      migrate(file, { current: SNAPSHOT_VERSION + 2, migrations: { 1: (f) => f } }),
    ).toThrow(new RegExp(`no upgrade from format v${SNAPSHOT_VERSION}`))
  })
})

describe('lazy sections', () => {
  it('refuses an unknown part', () => {
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as SnapshotJson
    ;(file['sections'] as Record<string, unknown>)['weird'] = {}
    expect(() => readSnapshot(JSON.stringify(file))).toThrow(SnapshotError)
    expect(pendingSection('weird')).toBeUndefined()
  })

  it('prepares without touching any store', () => {
    busySession()
    const text = serializeSnapshot(toSnapshot())
    useSimStore.getState().reset()
    const before = useSimStore.getState()
    const commit = prepareSnapshot(readSnapshot(text))
    expect(useSimStore.getState()).toBe(before)
    commit()
    expect(useSimStore.getState()).not.toBe(before)
  })
})

describe('corrupt, truncated or hostile input (fuzz)', () => {
  /** mulberry32: the fuzz is seeded, so a failure replays. */
  function rng(seed: number) {
    let s = seed >>> 0
    return () => {
      s = (s + 0x6d2b79f5) >>> 0
      let t = s
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  /** Load `text`; it must either load or fail with a SnapshotError that left every store as it was. */
  function loadOrRefuse(text: string): 'loaded' | 'refused' {
    const before = { sim: useSimStore.getState(), gem: useGemStore.getState(), mode: useModeStore.getState(), time: useTimeStore.getState() }
    try {
      applySnapshot(readSnapshot(text))
    } catch (e) {
      expect(e).toBeInstanceOf(SnapshotError)
      expect(useSimStore.getState()).toBe(before.sim)
      expect(useGemStore.getState()).toBe(before.gem)
      expect(useModeStore.getState()).toBe(before.mode)
      expect(useTimeStore.getState()).toBe(before.time)
      return 'refused'
    }
    // whatever was accepted has to run
    expect(() => run(2)).not.toThrow()
    return 'loaded'
  }

  it('refuses random bytes', () => {
    const r = rng(1)
    for (let n = 0; n < 200; n++) {
      const len = Math.floor(r() * 400)
      let text = ''
      for (let i = 0; i < len; i++) text += String.fromCharCode(Math.floor(r() * 256))
      if (n % 3 === 0) text = '{' + text // looks like JSON for a moment
      expect(loadOrRefuse(text)).toBe('refused')
    }
  })

  it('refuses a save cut short anywhere', () => {
    busySession()
    const text = serializeSnapshot(toSnapshot())
    const r = rng(2)
    for (let n = 0; n < 60; n++) expect(loadOrRefuse(text.slice(0, Math.floor(r() * text.length)))).toBe('refused')
    expect(loadOrRefuse('')).toBe('refused')
  })

  it('survives random edits to a valid save: each loads and runs, or is refused with nothing changed', () => {
    run(30)
    const text = serializeSnapshot(toSnapshot())
    const r = rng(3)
    const garbage = [null, true, -1, 1e308, 0.5, 'x', '', [], {}, [1, 2], { $f64: 'AAAA' }, { $num: 'NaN' }, { $f64: '!!' }, 2 ** 33, -0.5]
    const outcomes = { loaded: 0, refused: 0 }
    for (let n = 0; n < 150; n++) {
      const file = JSON.parse(text) as Record<string, unknown>
      // walk to a random node and replace, delete or add something there
      let node: Record<string, unknown> | unknown[] = file
      for (let depth = 0; depth < 12; depth++) {
        const keys = Object.keys(node)
        if (keys.length === 0) break
        const k = keys[Math.floor(r() * keys.length)]
        const child = (node as Record<string, unknown>)[k]
        const stop = r() < 0.2 || typeof child !== 'object' || child === null
        if (stop) {
          const op = r()
          if (op < 0.6) (node as Record<string, unknown>)[k] = garbage[Math.floor(r() * garbage.length)]
          else if (op < 0.8 && !Array.isArray(node)) delete (node as Record<string, unknown>)[k]
          else if (!Array.isArray(node)) (node as Record<string, unknown>)['extra'] = 1
          else (node as unknown[]).push(garbage[Math.floor(r() * garbage.length)])
          break
        }
        node = child as Record<string, unknown>
      }
      outcomes[loadOrRefuse(JSON.stringify(file))]++
    }
    // nearly every edit is caught; a few (a number changed to another valid number) are a different, valid save
    expect(outcomes.refused).toBeGreaterThan(100)
  })
})
