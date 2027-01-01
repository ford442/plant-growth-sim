/**
 * What the sim worker tells the page each frame, and how the page puts it back together (pure).
 *
 * Everything that is a number and moves — every plant's sizes and season, the focused plant's soil
 * slice with its uptake field, the weather, the counters — goes into one flat `Float64Array`, the
 * **frame**: written into a shared or transferred buffer, and exact (the page shows the very numbers
 * the sim has). The rest rarely changes and goes beside it as an ordinary message, the **side**,
 * holding only what is new since the last one. The sim's state is immutable, so "new" is a
 * comparison of references ({@link SideTracker}).
 *
 * The page's copy (the **mirror**) is a whole, valid `PlantRun`, but some of it lags on purpose:
 * the soil slices and stem tissues of plants that are not focused, the focused plant's tissue
 * while no view shows it, and the shared soil volume. Nothing on the page reads those. A save
 * does, so it asks the worker for the real thing.
 */
import type { ClimateState } from '../simulation/climate'
import { createMember, type EcoPlant } from '../simulation/ecosystem/member'
import type { EcosystemState } from '../simulation/ecosystem/ecosystem'
import { readGardenField, type GardenField, type GardenReading } from '../simulation/ecosystem/overlay'
import type { SoilForcing } from '../simulation/ecosystem/volume'
import { createIndividual, type Individual } from '../simulation/individual'
import { phenotypeOf } from '../simulation/phenotype'
import { PHENO_STAGES, type PhenologyState } from '../simulation/phenology'
import { LIMITING_FACTORS } from '../simulation/physiology'
import type { DayTally, HistoryRecord, PlantJournal } from '../simulation/plantSession'
import { focusFields, syncFocus } from '../simulation/plot'
import { SOIL_CELLS, SOIL_COLS, type SoilNodule, type SoilProfileId, type SoilState } from '../simulation/SoilField'
import type { TissueState } from '../simulation/TissueGrowth'
import type { PlantRun } from '../stores/simStore'
import type { WeatherState } from '../simulation/weather'

// ---------------------------------------------------------------------------
// The frame's layout: lists of the numeric fields, in order
// ---------------------------------------------------------------------------

type NumberKeys<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T]
type FlagKeys<T> = { [K in keyof T]-?: T[K] extends boolean ? K : never }[keyof T]

/** Every numeric (and yes / no) field of `T`: leaving one out is a compile error at `check`. */
interface Fields<T> {
  numbers: readonly NumberKeys<T>[]
  flags: readonly FlagKeys<T>[]
}
type Missing<T, F extends Fields<T>> = Exclude<NumberKeys<T>, F['numbers'][number]> | Exclude<FlagKeys<T>, F['flags'][number]>
const fields =
  <T>() =>
  <const F extends Fields<T>>(f: F, ...check: [Missing<T, F>] extends [never] ? [] : [missing: Missing<T, F>]): Fields<T> => {
    void check // (only its type matters)
    return f
  }

const PLANT = fields<Omit<Individual, 'eco'>>()({
  numbers: ['seed', 'x', 'z', 'yaw', 'age', 'height', 'biomass', 'waterStatus', 'nutrientStatus', 'stomata', 'growthRate', 'lsystemProgress'],
  flags: [],
})
const PHENOLOGY = fields<PhenologyState>()({ numbers: ['gdd', 'chill', 'leaf', 'senescence', 'shed', 'flower'], flags: ['flowered'] })
const ECO = fields<EcoPlant>()({
  numbers: ['light', 'lightMean', 'supply', 'nutrient', 'reach', 'demand', 'rootDepth', 'reserve', 'lifespan', 'offspring', 'generation'],
  flags: ['ripe'],
})
const WEATHER = fields<WeatherState>()({ numbers: ['temperature', 'humidity', 'light', 'precipitation', 'wind'], flags: [] })
const TODAY = fields<DayTally>()({ numbers: ['steps', 'plantSteps', 'growth', 'brightest'], flags: [] })
const CLIMATE = fields<ClimateState>()({ numbers: ['seed', 'day', 'gust'], flags: ['manual'] })
const ECOSYSTEM = fields<EcosystemState>()({ numbers: ['seed', 'tick', 'settled', 'nextId', 'shed', 'births', 'deaths'], flags: [] })
const FORCING = fields<SoilForcing>()({ numbers: ['rain', 'drying', 'temperature'], flags: [] })
const SOIL = fields<SoilState>()({
  numbers: [
    't', 'temperature', 'rootDepth', 'nextId', 'rng', 'demand', 'uptake', 'evaporation', 'drainage', 'supply', 'nutrient', 'pco2',
    'leachedSilica', 'leachedCalcium',
  ],
  flags: [],
})
const SOIL_FIELDS = ['water', 'silica', 'calcium', 'exchange', 'cementSilica', 'cementCalcite', 'roots', 'uptakeField'] as const
const SOIL_COLUMNS = ['rootFront', 'rootReach'] as const

const sizeOf = (f: { numbers: readonly unknown[]; flags: readonly unknown[] }) => f.numbers.length + f.flags.length
/** steps, time, part-step, plants, which one is focused, is there an ecosystem */
const HEAD = 6
const ROW = sizeOf(PLANT) + 1 + sizeOf(PHENOLOGY) + sizeOf(ECO)
const FIXED =
  HEAD + sizeOf(WEATHER) + sizeOf(TODAY) + 1 + sizeOf(WEATHER) + sizeOf(CLIMATE) + sizeOf(ECOSYSTEM) + sizeOf(FORCING) + sizeOf(SOIL) + 1 + SOIL_FIELDS.length * SOIL_CELLS + SOIL_COLUMNS.length * SOIL_COLS

/** `Float64`s a frame of this many plants takes. */
export const frameLength = (plants: number) => FIXED + plants * ROW

// ---------------------------------------------------------------------------
// The side message
// ---------------------------------------------------------------------------

/** What the page would like to be told besides the frame (`stores/simInterest.ts`). */
export interface Wants {
  /** The focused plant's stem tissue (the cellular view). */
  tissue: boolean
  /** The shared soil, read this way (the garden view; the ground wants only its top layer). */
  field: GardenReading | null
}
export const NO_WANTS: Wants = { tissue: false, field: null }

/** Who stands in the bed. Sent when a plant comes, goes, changes species or is focused. */
interface Bed {
  focusId: string
  soilProfile: SoilProfileId
  plants: { id: string; species: Individual['species']; seed: number; x: number; z: number; parent: string | null }[]
}

export interface Side {
  bed?: Bed
  climate?: Pick<ClimateState, 'preset' | 'offsets'>
  /** Keep the newest `keep` days you have, then add these. */
  history?: { keep: number; add: HistoryRecord[] }
  journal?: PlantJournal
  nodules?: SoilNodule[]
  tissue?: TissueState
  ecosystem?: Partial<Pick<EcosystemState, 'grid' | 'seedBank' | 'log' | 'census'>>
  field?: GardenField
}

/**
 * Milliseconds between two readings of the shared soil for the garden view. The ground of the other
 * views asks for less often: its colour moves slowly, and a soil on the GPU has to be fetched for it.
 */
const FIELD_MS = 200
const SURFACE_MS = 600

/** Remembers what the page has been told since it was given `run`. */
export class SideTracker {
  private sent: PlantRun
  private bedKey: string
  private tissue: TissueState | null = null
  private field: { overlay: GardenReading; of: EcosystemState['fields']; settled: number; at: number } | null = null

  constructor(run: PlantRun) {
    this.sent = run
    this.bedKey = bedKey(run)
    this.tissue = run.tissue
  }

  /** What is new in `run`, or null. `now` (ms) paces the soil field. */
  next(run: PlantRun, wants: Wants, now: number): Side | null {
    const was = this.sent
    if (run === was && !wants.tissue && !wants.field) return null
    this.sent = run
    const side: Side = {}

    const key = bedKey(run)
    if (key !== this.bedKey) {
      this.bedKey = key
      side.bed = {
        focusId: run.focusId,
        soilProfile: run.soilProfile,
        plants: run.plot.map((p) => ({ id: p.id, species: p.id === run.focusId ? run.species : p.species, seed: p.seed, x: p.x, z: p.z, parent: p.eco?.parent ?? null })),
      }
    }
    if (run.climate.offsets !== was.climate.offsets || run.climate.preset !== was.climate.preset) {
      side.climate = { preset: run.climate.preset, offsets: run.climate.offsets }
    }
    if (run.history !== was.history) side.history = historySince(was.history, run.history)
    if (run.journal !== was.journal) side.journal = run.journal
    if (run.soil.nodules !== was.soil.nodules) side.nodules = run.soil.nodules
    // the tissue while someone looks at it, and once when another plant is focused
    if (run.tissue !== this.tissue && (wants.tissue || run.focusId !== was.focusId)) side.tissue = this.tissue = run.tissue

    const eco = run.ecosystem
    if (eco && eco !== was.ecosystem) {
      const told: NonNullable<Side['ecosystem']> = {}
      const before = was.ecosystem
      if (eco.grid !== before?.grid) told.grid = eco.grid
      if (eco.seedBank !== before?.seedBank) told.seedBank = eco.seedBank
      if (eco.log !== before?.log) told.log = eco.log
      if (eco.census !== before?.census) told.census = eco.census
      if (Object.keys(told).length > 0) side.ecosystem = told
    }
    if (eco && wants.field && this.fieldDue(wants.field, eco, now)) {
      this.field = { overlay: wants.field, of: eco.fields, settled: eco.settled, at: now }
      side.field = readGardenField(eco, run.soilProfile, wants.field)
    }
    return Object.keys(side).length > 0 ? side : null
  }

  /** Would {@link next} read the shared soil now? (A GPU has to be asked for it first.) */
  wantsField({ ecosystem: eco }: PlantRun, wants: Wants, now: number): boolean {
    return Boolean(eco && wants.field && this.fieldDue(wants.field, eco, now))
  }

  /** As it sinks and dries, a few times a second; at once where an input has changed it (steps keep the same `fields`). */
  private fieldDue(overlay: GardenReading, eco: EcosystemState, now: number): boolean {
    const f = this.field
    if (!f || f.overlay !== overlay || f.of !== eco.fields) return true
    return f.settled !== eco.settled && now - f.at >= (overlay === 'surface' ? SURFACE_MS : FIELD_MS)
  }
}

const bedKey = (run: PlantRun) =>
  `${run.focusId}|${run.soilProfile}|${run.species}|${run.ecosystem ? 1 : 0}|${run.plot.map((p) => (p.id === run.focusId ? p.id : `${p.id}:${p.species}`)).join()}`

function historySince(was: readonly HistoryRecord[], now: readonly HistoryRecord[]): NonNullable<Side['history']> {
  const last = was[was.length - 1]
  const i = last ? now.lastIndexOf(last) : -1
  return { keep: i + 1, add: now.slice(i + 1) }
}

// ---------------------------------------------------------------------------
// Writing and reading
// ---------------------------------------------------------------------------

/** Walks a frame. */
class Cursor {
  i = 0
  constructor(readonly f: Float64Array) {}
  put(v: number) {
    this.f[this.i++] = v
  }
  take(): number {
    return this.f[this.i++]
  }
  write<T>(o: T, { numbers, flags }: Fields<T>) {
    for (const k of numbers) this.f[this.i++] = o[k] as number
    for (const k of flags) this.f[this.i++] = o[k] ? 1 : 0
  }
  /** Reads what `write` wrote: `was` itself if nothing in it moved, else a copy with the new values. */
  read<T extends object>(was: T, { numbers, flags }: Fields<T>): T {
    const { f } = this
    const start = this.i
    let same = true
    for (const k of numbers) same = Object.is(was[k], f[this.i++]) && same
    for (const k of flags) same = was[k] === (f[this.i++] === 1) && same
    if (same) return was
    const next = { ...was } as { [K in keyof T]: number | boolean | T[K] }
    let i = start
    for (const k of numbers) next[k] = f[i++]
    for (const k of flags) next[k] = f[i++] === 1
    return next as T
  }
}

/** Write `run`'s frame into `out` (at least {@link frameLength} long). */
export function writeFrame(out: Float64Array, run: PlantRun): void {
  const c = new Cursor(out)
  const eco = run.ecosystem
  // (an input may have changed the focused plant at the top level only)
  const plot = syncFocus(run.plot, run.focusId, run)
  c.put(run.steps)
  c.put(run.time)
  c.put(run.clockAccumulator)
  c.put(plot.length)
  c.put(plot.findIndex((p) => p.id === run.focusId))
  c.put(eco ? 1 : 0)
  c.write(run.weather, WEATHER)
  c.write(run.today, TODAY)
  c.put(LIMITING_FACTORS.indexOf(run.today.limiting))
  c.write(run.today.weather, WEATHER)
  c.write(run.climate, CLIMATE)
  if (eco) {
    c.write(eco, ECOSYSTEM)
    c.write(eco.forcing, FORCING)
  } else c.i += sizeOf(ECOSYSTEM) + sizeOf(FORCING)

  const { soil } = run
  c.write(soil, SOIL)
  c.put(soil.blockedAt ?? NaN)
  for (const k of [...SOIL_FIELDS, ...SOIL_COLUMNS]) {
    out.set(soil[k], c.i)
    c.i += soil[k].length
  }

  for (const p of plot) {
    c.write(p, PLANT)
    c.put(PHENO_STAGES.indexOf(p.phenology.stage))
    c.write(p.phenology, PHENOLOGY)
    if (p.eco) c.write(p.eco, ECO)
    else c.i += sizeOf(ECO)
  }
}

const NO_FIELDS: EcosystemState['fields'] = { water: new Float32Array(), solute: new Float32Array(), uptake: new Float32Array() }

/** The bed after a {@link Bed} message, before its numbers: plants the mirror knows, and stand-ins for new ones. */
function seat(was: PlantRun, bed: Bed, ecosystem: boolean): Individual[] {
  return bed.plants.map(({ parent, ...planting }) => {
    const known = was.plot.find((p) => p.id === planting.id)
    const { eco, ...plant }: Individual = known ? { ...known, species: planting.species } : createIndividual(planting, bed.soilProfile)
    return ecosystem ? { ...plant, eco: { ...(eco ?? createMember(phenotypeOf(plant).ecology, plant.seed)), parent } } : plant
  })
}

/** The mirror after a frame and its side message. Copies everything out of `f`. */
export function readFrame(was: PlantRun, f: Float64Array, side: Side | null): PlantRun {
  const c = new Cursor(f)
  const steps = c.take()
  const time = c.take()
  const clockAccumulator = c.take()
  const count = c.take()
  const focusAt = c.take()
  const isEco = c.take() === 1
  const weather = c.read(was.weather, WEATHER)
  let today = c.read(was.today, TODAY)
  const limiting = LIMITING_FACTORS[c.take()]
  const soFar = c.read(today.weather, WEATHER)
  if (limiting !== today.limiting || soFar !== today.weather) today = { ...today, limiting, weather: soFar }
  const climate = c.read(side?.climate ? { ...was.climate, ...side.climate } : was.climate, CLIMATE)

  let ecosystem: EcosystemState | null = null
  if (isEco) {
    // (the volume itself stays where it was: see the head of this file)
    const base = { fields: NO_FIELDS, forcing: { rain: 0, drying: 0, temperature: 0 }, ...was.ecosystem, ...side?.ecosystem } as EcosystemState
    ecosystem = { ...c.read(base, ECOSYSTEM), forcing: c.read(base.forcing, FORCING) }
  } else c.i += sizeOf(ECOSYSTEM) + sizeOf(FORCING)

  const plants = side?.bed ? seat(was, side.bed, isEco) : was.plot
  const focused = plants[focusAt]
  if (!focused || plants.length !== count) throw new Error('a frame does not match the bed it was sent for')

  const soil: SoilState = { ...c.read(focused.soil, SOIL) }
  const blockedAt = c.take()
  soil.blockedAt = Number.isNaN(blockedAt) ? null : blockedAt
  for (const k of SOIL_FIELDS) {
    soil[k] = f.slice(c.i, c.i + SOIL_CELLS)
    c.i += SOIL_CELLS
  }
  for (const k of SOIL_COLUMNS) {
    soil[k] = f.slice(c.i, c.i + SOIL_COLS)
    c.i += SOIL_COLS
  }
  if (side?.nodules) soil.nodules = side.nodules

  const plot = plants.map((p, i) => {
    let next: Individual = c.read(p, PLANT)
    const stage = PHENO_STAGES[c.take()]
    const phenology = c.read(stage === p.phenology.stage ? p.phenology : { ...p.phenology, stage }, PHENOLOGY)
    const eco = p.eco ? c.read(p.eco, ECO) : p.eco
    if (!p.eco) c.i += sizeOf(ECO)
    if (phenology !== p.phenology || eco !== p.eco || i === focusAt) next = eco ? { ...next, phenology, eco } : { ...next, phenology }
    if (i === focusAt) next = { ...next, soil, tissue: side?.tissue ?? p.tissue }
    return next
  })

  const history = side?.history ? [...(side.history.keep > 0 ? was.history.slice(-side.history.keep) : []), ...side.history.add] : was.history
  return {
    ...focusFields(plot[focusAt]),
    plot,
    focusId: side?.bed?.focusId ?? was.focusId,
    soilProfile: side?.bed?.soilProfile ?? was.soilProfile,
    weather,
    climate,
    time,
    steps,
    clockAccumulator,
    history,
    today,
    journal: side?.journal ?? was.journal,
    ecosystem,
  }
}

/** The mirror after a side message that came without numbers, because nothing moved: only a view has asked for more. */
export function withSide(was: PlantRun, { tissue }: Side): PlantRun {
  if (!tissue) return was
  return { ...was, tissue, plot: was.plot.map((p) => (p.id === was.focusId ? { ...p, tissue } : p)) }
}
