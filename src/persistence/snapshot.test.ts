import { beforeEach, describe, expect, it } from 'vitest'
import { useSimStore, type SimState } from '../stores/simStore'
import { useGemStore, type GemState } from '../stores/gemStore'
import { useModeStore } from '../stores/modeStore'
import { useTimeStore } from '../stores/timeStore'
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
    expect(() => readSnapshot(JSON.stringify(file))).toThrow(/newer version.*v2.*reads up to v1/)
  })

  it('loads a v1 file through a deliberate v2 migration', () => {
    busySession()
    const expected = dataOf(useSimStore.getState())
    const v1 = serializeSnapshot(toSnapshot())

    // A pretend v2: the plant section's `weather` moved under `climate`, and the
    // speed became "days per minute". Its reader undoes both before the sections see it.
    const toV2: Migration = (f) => {
      const sections = f['sections'] as { plant: { weather: unknown } }
      const { weather, ...plant } = sections.plant
      return {
        ...f,
        version: 2,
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
    const policy = { current: 2, migrations: { 1: toV2 } }
    const migrated = migrate(JSON.parse(v1) as SnapshotJson, policy)
    expect(migrated['version']).toBe(2)
    expect((migrated['sections'] as { plant: object }).plant).toHaveProperty('climate')

    // the v2 build reads it (here: undoes its v2 layout for the v1 sections) and gets the same plant
    useSimStore.getState().reset()
    const snap = readSnapshot(JSON.stringify(fromV2(migrated)), { current: 2, migrations: {} })
    applySnapshot(snap)
    expect(dataOf(useSimStore.getState())).toEqual(expected)
    expect(useTimeStore.getState().speed).toBe(3)
  })

  it('refuses a version with no upgrade path', () => {
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as SnapshotJson
    expect(() => migrate(file, { current: 3, migrations: { 1: (f) => f } })).toThrow(/no upgrade from format v2/)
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
