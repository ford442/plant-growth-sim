import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clockUsers, registerModeTicker, startSimClock, tickSimulations, type ClockEnv } from './clockDriver'
import { useGemStore } from './gemStore'
import { useLyticStore } from './lyticStore'
import { useModeStore } from './modeStore'
import { useParasiteStore } from './parasiteStore'
import { runOf, setPlantRemote, useSimStore } from './simStore'
import { useTimeStore } from './timeStore'
import { MAX_FRAME_SECONDS, PLANT_STEP_DAYS } from '../simulation/clock'
import { NO_OFFSETS } from '../simulation/climate'
import { stepSession } from '../simulation/plantSession'
import { FakeWorker } from '../testing/fakeWorker'
import { NO_WANTS } from '../worker/frame'
import { SimClient } from '../worker/simClient'
import { attachSimulationRecovery, resumeAfterCanvasReplacement } from '../rendering/simulationRecovery'

/** A hand-cranked requestAnimationFrame: nothing runs until the test says so. */
function fakeEnv() {
  let nextHandle = 1
  const pending = new Map<number, (nowMs: number) => void>()
  let requested = 0
  const env: ClockEnv = {
    requestFrame: (cb) => {
      const h = nextHandle++
      requested++
      pending.set(h, cb)
      return h
    },
    cancelFrame: (h) => void pending.delete(h),
  }
  return {
    env,
    /** Fire every callback queued right now at time `nowMs`. */
    flush: (nowMs: number) => {
      const batch = [...pending.entries()]
      pending.clear()
      for (const [, cb] of batch) cb(nowMs)
    },
    pending: () => pending.size,
    requested: () => requested,
  }
}

const sim = () => useSimStore.getState()

beforeEach(() => {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(1)
  useModeStore.setState({ mode: 'plant' })
  sim().reset()
  sim().setWeather({ temperature: 22, light: 1, precipitation: 5, humidity: 0.6, wind: 0 })
})

describe('one shared clock', () => {
  it('any number of holders (StrictMode, a remounted canvas, a second view) run exactly one loop', () => {
    const f = fakeEnv()
    const stopA = startSimClock(f.env)
    const stopB = startSimClock(f.env) // e.g. a remount while the first is still mounted
    expect(clockUsers()).toBe(2)
    expect(f.pending()).toBe(1)
    expect(f.requested()).toBe(1)

    f.flush(0)
    f.flush(100)
    expect(f.pending()).toBe(1) // still one loop, not two

    stopA()
    expect(f.pending()).toBe(1) // B still holds it
    stopA() // releasing twice is harmless
    expect(clockUsers()).toBe(1)
    stopB()
    expect(clockUsers()).toBe(0)
    expect(f.pending()).toBe(0) // last holder gone → loop cancelled
  })

  it('a remount (release then re-acquire) restarts cleanly with no catch-up from the gap', () => {
    const f = fakeEnv()
    const stop = startSimClock(f.env)
    f.flush(0)
    f.flush(16)
    stop()
    const ageBefore = sim().age

    // ten minutes later the clock is started again
    const stop2 = startSimClock(f.env)
    f.flush(600_000) // first frame has no predecessor → dt 0
    expect(sim().age).toBe(ageBefore)
    f.flush(600_100)
    // one clamped frame (plus at most the fraction of a step the accumulator was already holding)
    expect(sim().age - ageBefore).toBeLessThanOrEqual(MAX_FRAME_SECONDS + PLANT_STEP_DAYS + 1e-9)
    stop2()
  })

  it('a backgrounded tab (huge gap between frames) cannot jump the plant', () => {
    const f = fakeEnv()
    const stop = startSimClock(f.env)
    f.flush(0)
    f.flush(5_000) // 5 s with no frame
    expect(sim().age).toBeLessThanOrEqual(MAX_FRAME_SECONDS + 1e-9)
    f.flush(5_016)
    expect(sim().age).toBeLessThan(MAX_FRAME_SECONDS + 0.05)
    stop()
  })

  it('ticks keep running while no canvas exists: the driver depends on nothing in the scene', () => {
    const f = fakeEnv()
    const stop = startSimClock(f.env)
    f.flush(0)
    for (let i = 1; i <= 30; i++) f.flush(i * (1000 / 60)) // half a second of 60 Hz frames
    expect(sim().age).toBeCloseTo(0.5, 6)
    stop()
  })
})

describe('time controls stay on the stores', () => {
  it('pausing freezes sim time; frames still arrive; resuming continues from where it stopped', () => {
    const f = fakeEnv()
    const stop = startSimClock(f.env)
    f.flush(0)
    for (let i = 1; i <= 30; i++) f.flush(i * 20)
    const frozen = sim().age
    expect(frozen).toBeGreaterThan(0)

    useTimeStore.getState().pause()
    for (let i = 31; i <= 90; i++) f.flush(i * 20)
    expect(sim().age).toBe(frozen)
    expect(f.pending()).toBe(1) // the loop never stopped

    useTimeStore.getState().play()
    f.flush(91 * 20)
    f.flush(92 * 20)
    expect(sim().age).toBeGreaterThan(frozen)
    expect(sim().age - frozen).toBeLessThanOrEqual(0.05) // no burst for the paused minute
    stop()
  })

  describe('WebGL context recovery', () => {
    it.each([true, false])('freezes the clock and restores the previous playing state (%s)', (playing) => {
      const f = fakeEnv()
      const stop = startSimClock(f.env)
      const canvas = new EventTarget()
      const detach = attachSimulationRecovery(
        { domElement: canvas },
        { onLost: () => {}, onRestored: () => {} },
      )
      f.flush(0)
      f.flush(100)
      if (!playing) useTimeStore.getState().pause()
      const age = sim().age

      const event = new Event('webglcontextlost', { cancelable: true })
      canvas.dispatchEvent(event)
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
      expect(event.defaultPrevented).toBe(true)
      expect(useTimeStore.getState().isPlaying).toBe(false)
      useTimeStore.getState().play()
      f.flush(5_000)
      expect(sim().age).toBe(age)

      canvas.dispatchEvent(new Event('webglcontextrestored'))
      expect(useTimeStore.getState().isPlaying).toBe(playing)
      f.flush(10_000)
      expect(sim().age).toBe(age)
      f.flush(10_100)
      if (playing) expect(sim().age).toBeGreaterThan(age)
      else expect(sim().age).toBe(age)
      detach()
      stop()
    })

    it('releases the pause if a lost canvas is removed before restoration', () => {
      const canvas = new EventTarget()
      const detach = attachSimulationRecovery(
        { domElement: canvas },
        { onLost: () => {}, onRestored: () => {} },
      )
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
      expect(useTimeStore.getState().contextLost).toBe(true)
      detach()
      expect(useTimeStore.getState().contextLost).toBe(false)
      expect(useTimeStore.getState().isPlaying).toBe(true)
    })

    it('keeps the clock paused until a lost node-renderer canvas is replaced', () => {
      const f = fakeEnv()
      const stop = startSimClock(f.env)
      const canvas = new EventTarget()
      const detach = attachSimulationRecovery(
        { domElement: canvas },
        { onLost: () => {}, onRestored: () => {} },
        false,
      )
      f.flush(0)
      f.flush(100)
      const age = sim().age
      canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
      detach()
      f.flush(5_000)
      expect(useTimeStore.getState().isPlaying).toBe(false)
      expect(sim().age).toBe(age)
      resumeAfterCanvasReplacement()
      f.flush(10_000)
      expect(useTimeStore.getState().isPlaying).toBe(true)
      expect(sim().age).toBe(age)
      f.flush(10_100)
      expect(sim().age).toBeGreaterThan(age)
      stop()
    })
  })

  it('speed scales days per second; reset() returns the seedling and zeroes the carried time', () => {
    useTimeStore.getState().setSpeed(2)
    tickSimulations(0.1) // 0.1 s × 2 d/s = 0.2 d = 9.6 steps: nine run, 0.6 of a step is owed
    expect(sim().age).toBeCloseTo(9 * PLANT_STEP_DAYS, 9)
    expect(sim().clockAccumulator).toBeCloseTo(0.6, 9)
    tickSimulations(0.01) // a part-step is owed…
    expect(sim().clockAccumulator).toBeGreaterThan(0)

    sim().reset()
    expect(sim().age).toBe(0)
    expect(sim().time).toBe(0)
    expect(sim().height).toBe(0.15)
    expect(sim().clockAccumulator).toBe(0)
  })

  it('changing the species / soil / mode does not reset age (only reset() does)', () => {
    tickSimulations(0.1) // 4.8 steps: four run, 0.8 is owed
    const age = sim().age
    sim().setSpecies('oak')
    sim().setSoilProfile('limestone')
    useModeStore.setState({ mode: 'gem' })
    expect(sim().age).toBe(age)
    useModeStore.setState({ mode: 'plant' })
    tickSimulations(0.1)
    expect(sim().age).toBeCloseTo(age + 5 * PLANT_STEP_DAYS, 9) // 0.8 owed + 4.8 = 5.6: five run
  })
})

describe('per-mode tickers', () => {
  afterEach(() => {
    registerModeTicker('parasite', () => {}) // do not leak a test ticker into the next test
    useLyticStore.getState().setActive(false)
  })

  it('the plant and the crystal tick in every mode, with no ticker registered', () => {
    for (const mode of ['plant', 'gem', 'parasite'] as const) {
      useModeStore.setState({ mode })
      registerModeTicker('parasite', () => {}) // parasite mode with nothing to run still ticks the always-on stores
      sim().reset()
      useGemStore.getState().reset()
      tickSimulations(0.1) // 0.1 d at 1 d/s: four plant steps and 0.4 of a crystal step
      expect(sim().age).toBeCloseTo(4 * PLANT_STEP_DAYS, 9)
      expect(useGemStore.getState().clockAccumulator).toBeCloseTo(0.4, 9)
    }
  })

  it('a mode\'s ticker runs only while that mode is showing, and gets the clamped frame', () => {
    const seen: number[] = []
    registerModeTicker('parasite', (dt) => seen.push(dt))
    tickSimulations(0.05) // plant mode
    useModeStore.setState({ mode: 'gem' })
    tickSimulations(0.05)
    expect(seen).toEqual([])
    useModeStore.setState({ mode: 'parasite' })
    tickSimulations(0.05)
    tickSimulations(5) // a backgrounded tab: the ticker must not see 5 s
    tickSimulations(Number.NaN)
    expect(seen).toEqual([0.05, MAX_FRAME_SECONDS, 0])
  })

  it('registering again replaces the ticker (a remounted chunk, a hot reload) rather than doubling it', () => {
    let calls = 0
    registerModeTicker('parasite', () => calls++)
    registerModeTicker('parasite', () => calls++)
    useModeStore.setState({ mode: 'parasite' })
    tickSimulations(0.05)
    expect(calls).toBe(1)
  })

  it('parasite mode: loading its chunk registers the ticker that drives the world, or the lytic sandbox instead of it', async () => {
    const { tickParasiteMode } = await import('../modes/parasite/runtime') // what the lazy chunk does on load
    useModeStore.setState({ mode: 'parasite' })
    useParasiteStore.getState().reset()
    useLyticStore.getState().replay()
    const world0 = useParasiteStore.getState().world
    const lytic0 = useLyticStore.getState().lytic

    // the world is ticked …
    useTimeStore.getState().setSpeed(3)
    for (let i = 0; i < 10; i++) tickSimulations(0.1)
    expect(useParasiteStore.getState().world).not.toBe(world0)
    expect(useLyticStore.getState().lytic).toBe(lytic0)

    // … until the sandbox view is mounted, which takes the clock instead of it
    const world1 = useParasiteStore.getState().world
    useLyticStore.getState().setActive(true)
    for (let i = 0; i < 10; i++) tickSimulations(0.1)
    expect(useParasiteStore.getState().world).toBe(world1)
    expect(useLyticStore.getState().lytic).not.toBe(lytic0)

    // outside parasite mode nothing of it runs
    useLyticStore.getState().setActive(false)
    useModeStore.setState({ mode: 'plant' })
    const world2 = useParasiteStore.getState().world
    tickSimulations(0.1)
    expect(useParasiteStore.getState().world).toBe(world2)
    expect(tickParasiteMode).toBeTypeOf('function')
  }, 60_000)
})

describe('with the plants in the sim worker', () => {
  let worker: FakeWorker
  let client: SimClient
  beforeEach(async () => {
    sim().startSeasons()
    worker = new FakeWorker()
    client = new SimClient(worker, {
      soil: 'js',
      gpu: false,
      shared: null,
      current: () => runOf(sim()),
      show: (run) => useSimStore.setState(run),
      wants: () => NO_WANTS,
      onField: () => {},
      onUndo: () => {},
      onReady: () => {},
      onSoil: () => {},
      onFail: (message) => {
        throw new Error(message)
      },
    })
    setPlantRemote(client)
    await worker.idle()
  })
  afterEach(() => {
    setPlantRemote(null)
    client.close()
    sim().setClimate({ manual: true, preset: 'temperate', offsets: NO_OFFSETS })
    sim().setEcosystem(false)
  })

  const ticks = () => worker.sent.filter((t) => t === 'tick').length
  /** One animation frame of the page, and the worker's answer to it (which the next frame shows). */
  const frame = async (f: ReturnType<typeof fakeEnv>, nowMs: number) => {
    f.flush(nowMs)
    await worker.idle()
  }

  afterEach(() => stop?.())
  let stop: (() => void) | undefined
  it('the driver only sends the time: the worker steps, and the page shows what it answers', async () => {
    const f = fakeEnv()
    stop = startSimClock(f.env)
    useTimeStore.getState().setSpeed(3)
    let truth = runOf(sim())
    await frame(f, 0) // no time has passed yet
    f.flush(100)
    expect(sim().steps).toBe(0) // the page stepped nothing itself
    expect(ticks()).toBe(2)
    await worker.idle()
    await frame(f, 100)
    const steps = sim().steps
    expect(steps).toBeGreaterThan(0)
    for (let i = 0; i < steps; i++) truth = stepSession(truth)
    expect(sim().biomass).toBe(truth.biomass)
    expect(sim().climate).toEqual(truth.climate)
  })

  it('a worker slower than the page is not flooded, and the time it missed is dropped', async () => {
    const f = fakeEnv()
    stop = startSimClock(f.env)
    useTimeStore.getState().setSpeed(3)
    f.flush(0)
    for (let i = 1; i <= 50; i++) f.flush(i * 100) // five seconds without an answer
    expect(ticks()).toBe(1)
    await worker.idle()
    await frame(f, 5100)
    expect(ticks()).toBe(2)
    await frame(f, 5100)
    expect(sim().steps).toBeGreaterThan(0)
    expect(sim().steps * PLANT_STEP_DAYS).toBeLessThanOrEqual(3 * MAX_FRAME_SECONDS + 1e-9)
  })

  it('a paused clock asks once for what the view needs and then sends nothing, and the crystal still grows on the page', async () => {
    useTimeStore.getState().pause()
    for (let i = 0; i < 5; i++) {
      tickSimulations(0.1)
      await worker.idle()
    }
    expect(ticks()).toBe(1)
    expect(sim().steps).toBe(0)
    useTimeStore.getState().play()
    useTimeStore.getState().setSpeed(3)
    const age = useGemStore.getState().crystal.age
    for (let i = 0; i < 10; i++) tickSimulations(0.1)
    expect(useGemStore.getState().crystal.age).toBeGreaterThan(age)
    await worker.idle()
  })
})
