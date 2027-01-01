import { create } from 'zustand'
import { advanceClock } from '../simulation/clock'
import { createClimate, MANUAL_CLIMATE, restartClimate, type ClimateSettings, type ClimateState } from '../simulation/climate'
import type { PhenologyState } from '../simulation/phenology'
import type { Individual } from '../simulation/plot'
import type { EcosystemState, SoilEngine } from '../simulation/ecosystem/ecosystem'
import {
  applyPlantEvent,
  createPlantSession,
  journalEvent,
  stepSession,
  type DayTally,
  type HistoryRecord,
  type PlantEvent,
  type PlantJournal,
  type PlantOrigin,
  type PlantSession,
} from '../simulation/plantSession'
import type { SoilProfileId, SoilState } from '../simulation/SoilField'
import type { TissueState } from '../simulation/TissueGrowth'
import { isToolEvent, UndoStack, type UndoTop } from '../simulation/undoStack'
import type { WeatherState } from '../simulation/weather'
import { useTimeStore } from './timeStore'

export type { SoilProfileId }

export type { SpeciesId } from '../simulation/species'
import type { SpeciesId } from '../simulation/species'

export interface SimState {
  // identity
  species: SpeciesId
  setSpecies: (s: SpeciesId) => void

  // the bed (simulation/plot.ts): every individual under the same weather and clock.
  // The top-level plant fields below mirror the focused one; `tick` keeps its slot in sync.
  plot: Individual[]
  focusId: string
  /** Focus another individual: its fields become the top-level plant. Time does not move. */
  setFocus: (id: string) => void
  /** Replant the focused slot as a new seedling of `species`; the rest of the bed keeps growing. */
  replantFocus: (species: SpeciesId) => void

  // time (play/pause + speed live in timeStore, shared by every mode)
  time: number // simulation days
  /**
   * Spend `dt` real seconds on the shared clock (`simulation/clock.ts`): the frame is
   * clamped, accumulated and run as fixed steps. Called from exactly one place — the
   * driver in `clockDriver.ts`.
   */
  tick: (dt: number) => void
  /** Part of a fixed step already owed, in [0, 1); carried between frames by `tick`. */
  clockAccumulator: number
  reset: () => void

  /** Fixed steps since the run started (exact; `time` is their float sum). */
  steps: number
  /**
   * Every input since the run started, stamped with its step (`simulation/plantSession.ts`).
   * Replaying it reproduces the bed bit for bit; it is what a share link carries.
   */
  journal: PlantJournal
  /** The focused plant day by day (ring buffer of `HISTORY_CAPACITY` days). */
  history: HistoryRecord[]
  /** The day in progress, as running means. */
  today: DayTally

  // weather
  weather: WeatherState
  /** Set the weather by hand. While a climate runs this switches it to manual (see `climate`). */
  setWeather: (partial: Partial<WeatherState>) => void

  /**
   * The calendar and the weather generator (`simulation/climate.ts`). While it runs it writes
   * `weather` every step and the plants live through its seasons; while `manual` the weather is
   * the sliders' and there are none. A store nobody told otherwise is manual; the app opens a
   * new session with {@link startSeasons}.
   */
  climate: ClimateState
  /** Change the preset or the offsets, or switch between the generator and manual weather. */
  setClimate: (partial: Partial<ClimateSettings>) => void
  /** Start a new run on 1 April in a temperate climate, as an ecosystem. */
  startSeasons: () => void

  /**
   * The shared soil and canopy, the seeds in the ground and the census
   * (`simulation/ecosystem/`), or null: six plants that never meet. Like the climate, off in a
   * store nobody told otherwise and on in a new session.
   */
  ecosystem: EcosystemState | null
  setEcosystem: (on: boolean) => void
  /** Take a plant out of the ecosystem (its neighbours get its light and water). Never the last one. */
  removePlant: (id: string) => void
  /** Put a seed of `species` in the ground, metres from the middle of the bed (`sowProblem` says where not). */
  sowPlant: (species: SpeciesId, x: number, z: number) => void
  /** Pour on a patch of the bed, once or more. Pours of one `stroke` ({@link newStroke}: the can held down) are undone together. */
  waterPatch: (x: number, z: number, stroke: number, pours?: number) => void
  /** What {@link undo} would take back: the last sowing, watering or felling. Null: nothing. */
  undoable: UndoTop | null
  /**
   * Go back to just before the last of those: the bed, the clock and the journal, with everything since.
   * `done` hears the step it went back to, once it has (a worker answers later), or nothing if there was nothing to undo.
   */
  undo: (done?: (step: number) => void) => void

  /** Replace the whole plant session: a restored save, a replayed link, a new run. */
  load: (run: PlantRun) => void

  // plant status (simplified for now)
  age: number // days
  height: number // m
  biomass: number // relative
  waterStatus: number // 0-1 (wilting to turgid); follows root water uptake from the soil field
  nutrientStatus: number // 0-1 calcium nutrition from the root zone; scales growth
  stomata: number // 0-1 how far the leaves' pores are open; follows weather and leaf water with a lag
  growthRate: number // biomass per day, in the last step (0 every night: readouts use `readoutGrowth`)

  // L-system development (for architecture view). `lsystemProgress` is the continuous
  // stage — it advances with the weather-driven growth rate, so branching slows, stalls
  // and resumes together with height/biomass. The view blends generation
  // floor(progress) into the next by its fractional part (see LSystemMorph.ts), while
  // `lsystemIterations` is that count's whole part, derived by the stepper (nothing sets it).
  lsystemProgress: number
  lsystemIterations: number

  // where the focused plant is in its year: buds, leaves, flowers, autumn colour, dormancy
  phenology: PhenologyState

  // stem tissue (cambium / xylem / phloem cell files; the cellular view derives its geometry from this)
  tissue: TissueState

  // focused plant's soil slice: water, dissolved minerals, cement, nodules, roots
  // (SoilField.ts). Rain reaches the plant only through it.
  soilProfile: SoilProfileId
  /** Switch soil parent material: rebuilds every root zone (the plants keep growing). */
  setSoilProfile: (p: SoilProfileId) => void
  soil: SoilState
}

const defaultWeather: WeatherState = {
  temperature: 22,
  humidity: 0.6,
  light: 0.85,
  precipitation: 0,
  wind: 1.2,
}

const defaultSoil: SoilProfileId = 'loam'

/** A plant session with its inputs and its part-step: everything {@link SimState.load} puts in place. */
export type PlantRun = PlantSession & Pick<SimState, 'journal' | 'clockAccumulator'>

/** The slice of store state one plant step reads and writes (no actions). */
export function snapshotOf(s: SimState): PlantSession {
  return {
    plot: s.plot,
    focusId: s.focusId,
    species: s.species,
    soilProfile: s.soilProfile,
    weather: s.weather,
    climate: s.climate,
    time: s.time,
    age: s.age,
    height: s.height,
    biomass: s.biomass,
    waterStatus: s.waterStatus,
    nutrientStatus: s.nutrientStatus,
    stomata: s.stomata,
    growthRate: s.growthRate,
    lsystemProgress: s.lsystemProgress,
    lsystemIterations: s.lsystemIterations,
    phenology: s.phenology,
    tissue: s.tissue,
    soil: s.soil,
    steps: s.steps,
    history: s.history,
    today: s.today,
    ecosystem: s.ecosystem,
  }
}

/** The store's plant session as one value, with its inputs and its part-step. */
export const runOf = (s: SimState): PlantRun => ({ ...snapshotOf(s), journal: s.journal, clockAccumulator: s.clockAccumulator })

/**
 * Something that runs the plant session elsewhere: the sim worker, through `worker/simClient.ts`.
 * While one is attached this store is its **mirror**: `tick` only passes real time on, inputs and
 * loads are handed over, and the remote writes back what it hears (`useSimStore.setState`).
 * Without one — no worker here, or it failed — the store steps the session itself.
 */
export interface PlantRemote {
  /** Does it run the session now? Until it does, the store is the state. */
  readonly running: boolean
  tick: (dt: number, speed: number, playing: boolean) => void
  /** An input that changes the session. False: not taken, apply it here. */
  input: (ev: PlantEvent, stroke: number) => boolean
  /** Take back the last action of a garden tool, and say when that is done. False: not taken, do it here. */
  undo: (done?: (step: number) => void) => boolean
  /** Is an undo on its way? Then the store still holds what it takes back. */
  readonly undoing: boolean
  /** The store now holds this session: go on from it. */
  load: (run: PlantRun) => void
}

let remote: PlantRemote | null = null
export function setPlantRemote(r: PlantRemote | null): void {
  remote = r
}

/** How the store itself steps an ecosystem's soil, if not with the pure js engine. */
let localSoil: SoilEngine | undefined
export function setLocalSoilEngine(engine: SoilEngine | undefined): void {
  localSoil = engine
}
const localStep = (s: PlantSession, days: number) => stepSession(s, days, { engine: localSoil })

/** What the garden tools did, while the store runs the session itself. */
const past = new UndoStack<PlantRun>()
/** The remote says what its undo would take back (and that the page's own stack is not the one that counts). */
export function mirrorUndo(undoable: UndoTop | null): void {
  past.clear()
  const was = useSimStore.getState().undoable
  if (undoable?.kind !== was?.kind || undoable?.step !== was?.step) useSimStore.setState({ undoable })
}

let strokes = 0
/** Names one action of a tool, whatever number of inputs it takes. */
export const newStroke = (): number => ++strokes

/** A run from `origin`, with an empty journal: the first load and `reset`. */
function freshRun(origin: PlantOrigin): PlantRun {
  return { ...createPlantSession(origin), journal: { origin, events: [] }, clockAccumulator: 0 }
}

export const useSimStore = create<SimState>((set, get) => {
  /**
   * Every input to the bed goes through here: the pure `applyPlantEvent` (the one a
   * replay uses too), then into the journal at the current step count. An input that
   * changes nothing is not written down.
   */
  const input = (ev: PlantEvent, stroke = newStroke()) => {
    const s = get()
    const before = snapshotOf(s)
    const next = applyPlantEvent(before, ev, remote?.running)
    // (while an undo is on its way, what changes nothing here may change the session it goes back to: the remote decides)
    if (next === before && !remote?.undoing) return
    if (remote?.input(ev, stroke) || next === before) return
    if (isToolEvent(ev)) past.push(runOf(s), ev, stroke)
    set({ ...next, journal: journalEvent(s.journal, ev, s.steps), undoable: past.top })
  }

  return {
    ...freshRun({ species: 'sunflower', soilProfile: defaultSoil, weather: defaultWeather, climate: MANUAL_CLIMATE }),

    // the stepper reads `species` from the state it steps, so this is also the swap of the physiology table
    setSpecies: (species) => input({ kind: 'species', species }),
    setFocus: (id) => input({ kind: 'focus', id }),
    replantFocus: (species) => input({ kind: 'replant', species }),
    setWeather: (partial) => input({ kind: 'weather', weather: { ...get().weather, ...partial } }),
    setClimate: (partial) => {
      const { manual, preset, offsets } = get().climate
      input({ kind: 'climate', settings: { manual, preset, offsets, ...partial } })
    },
    startSeasons: () => {
      const { species, soilProfile, weather } = get()
      get().load(freshRun({ species, soilProfile, weather, climate: createClimate(), ecosystem: true }))
    },
    setEcosystem: (on) => input({ kind: 'ecosystem', on }),
    removePlant: (id) => input({ kind: 'remove', id }),
    sowPlant: (species, x, z) => input({ kind: 'sow', species, x, z }),
    waterPatch: (x, z, stroke, pours = 1) => input({ kind: 'water', x, z, pours }, stroke),
    undoable: null,
    undo: (done) => {
      if (remote?.undo(done)) return
      const before = past.pop()
      if (!before) return
      set({ ...before, undoable: past.top })
      done?.(before.steps)
    },
    load: (run) => {
      past.clear()
      set({ ...run, undoable: null })
      remote?.load(run)
    },
    setSoilProfile: (soilProfile) => input({ kind: 'soil', soilProfile }),

    tick: (dt) => {
      const { isPlaying, speed } = useTimeStore.getState()
      if (remote) return remote.tick(dt, speed, isPlaying)
      const before = get()
      // the whole bed on the one clock: every individual, once per fixed step (plus the step count and the day's history)
      const r = advanceClock(snapshotOf(before), localStep, before.clockAccumulator, { dt, speed, playing: isPlaying })
      if (r.steps === 0) {
        // paused, or less than one step owed: only the part-step bookkeeping may have moved
        if (r.accumulator !== before.clockAccumulator) set({ clockAccumulator: r.accumulator })
        return
      }
      set({ ...r.state, clockAccumulator: r.accumulator })
    },
    reset: () => {
      useTimeStore.getState().play()
      const { species, soilProfile, weather, climate, ecosystem } = get()
      // slot 0 is the focus after a reset; the journal starts again from here (and the calendar from 1 April)
      get().load(freshRun({ species, soilProfile, weather, climate: restartClimate(climate), ecosystem: ecosystem !== null || undefined }))
    },
  }
})
