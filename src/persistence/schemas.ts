/**
 * Guards for the plant and gem sections of a snapshot (the parasite one lives in its
 * lazy chunk, `modes/parasite/persist.ts`). Each `obj<…>` is checked against the state
 * interface it guards, so a field added to `SoilState`, `TissueState`, `CrystalState`…
 * is a compile error here until it is listed.
 *
 * What the seasons added (phenology, the climate, the wood's calendar) reads as "there were
 * none" when it is absent, so saves and links from before them open as they were. So does the
 * ecosystem: absent, the plants of the bed never meet.
 */
import type { CrystalState, CrystalStatus, GrowthZone, Nucleus } from '../simulation/CrystalGrowth'
import type { Vec3 } from '../simulation/CrystalHabit'
import type { GemstoneId, GeologyState } from '../simulation/GemstonePresets'
import { CLIMATE_PRESET_IDS, type ClimateOffsets, type ClimatePresetId, type ClimateSettings, type ClimateState } from '../simulation/climate'
import { IN_LEAF, type PhenologyState, type PhenoStage } from '../simulation/phenology'
import type { Individual } from '../simulation/plot'
import { MAX_CENSUS, MAX_LOG, type CensusRecord, type EcosystemState, type LifeEvent } from '../simulation/ecosystem/ecosystem'
import type { EcoPlant } from '../simulation/ecosystem/member'
import { MAX_SEED_BANK, type Seed } from '../simulation/ecosystem/population'
import { GARDEN_GRID, gridCells, type SoilGrid } from '../simulation/ecosystem/soilKernel'
import type { SoilForcing } from '../simulation/ecosystem/volume'
import type { DayTally, HistoryRecord, JournalEntry, PlantEvent, PlantJournal, PlantOrigin } from '../simulation/plantSession'
import { HISTORY_CAPACITY, STEPS_PER_DAY } from '../simulation/plantSession'
import type { LimitingFactor } from '../simulation/physiology'
import {
  SOIL_CELLS,
  SOIL_COLS,
  SOIL_ROWS,
  type SoilMineral,
  type SoilNodule,
  type SoilProfileId,
  type SoilState,
} from '../simulation/SoilField'
import { SPECIES_IDS, type SpeciesId } from '../simulation/species'
import type {
  CambialCell,
  RadialFile,
  RingRecord,
  TissueCell,
  TissueCellKind,
  TissueCellVariant,
  TissueSeason,
  TissueState,
} from '../simulation/TissueGrowth'
import type { WeatherState } from '../simulation/weather'
import {
  arr,
  bool,
  defaulted,
  int,
  literal,
  nullable,
  num,
  obj,
  oneOf,
  optional,
  range,
  str,
  tuple,
  u32,
  f32,
  f64,
  SnapshotError,
  type Guard,
} from './guard'

/** A PRNG state: `x >>> 0` (unsigned) or `x | 0` (signed), depending on the generator. */
export const rngState: Guard<number> = int(-0x80000000, 0xffffffff)
const count = int(0, Number.MAX_SAFE_INTEGER)

// --- vocabulary -------------------------------------------------------------

export const speciesId = oneOf<SpeciesId>({ sunflower: true, oak: true, rose: true, fern: true, bamboo: true, ivy: true })
export const soilProfileId = oneOf<SoilProfileId>({ loam: true, volcanic: true, limestone: true })
export const gemstoneId = oneOf<GemstoneId>({ quartz: true, amethyst: true, diamond: true, ruby: true, emerald: true, topaz: true })

export const weather = obj<WeatherState>({
  temperature: range(-60, 70),
  humidity: range(0, 1),
  light: range(0, 1),
  precipitation: range(0, 1000),
  wind: range(0, 100),
})

// --- seasons ------------------------------------------------------------------

const presetIds = Object.fromEntries(CLIMATE_PRESET_IDS.map((id) => [id, true])) as Record<ClimatePresetId, true>
const climatePreset = oneOf<ClimatePresetId>(presetIds)

const climateOffsets = obj<ClimateOffsets>({
  temperature: range(-60, 60),
  humidity: range(-1, 1),
  light: range(0, 10),
  precipitation: range(0, 100),
  wind: range(0, 100),
})

const climateSettings = obj<ClimateSettings>({ manual: bool, preset: climatePreset, offsets: climateOffsets })

export const climateState = obj<ClimateState>({
  manual: bool,
  preset: climatePreset,
  offsets: climateOffsets,
  seed: u32,
  day: range(0, 1_000_000),
  gust: range(-100, 100),
})

export const phenologyState = obj<PhenologyState>({
  stage: oneOf<PhenoStage>({ dormant: true, budbreak: true, vegetative: true, flowering: true, senescing: true, dead: true }),
  gdd: range(0, 1e9),
  chill: range(0, 1e9),
  leaf: range(0, 1),
  senescence: range(0, 1),
  shed: range(0, 1),
  flower: range(0, 1),
  flowered: bool,
})

// --- stem tissue --------------------------------------------------------------

const tissueCell = obj<TissueCell>({
  kind: oneOf<TissueCellKind>({ xylem: true, phloem: true }),
  variant: oneOf<TissueCellVariant>({ vessel: true, fibre: true, sieve: true, companion: true }),
  size: num,
  birthSize: num,
  target: num,
  expand: num,
  maturity: num,
  ring: count,
  early: bool,
  tone: num,
})

const radialFile = obj<RadialFile>({
  xylem: arr(tissueCell, 4096),
  cambium: obj<CambialCell>({ cycle: num, size: num }),
  phloem: arr(tissueCell, 4096),
  retired: count,
  retiredSize: num,
  sincePhloem: count,
  pace: num,
  rng: rngState,
})

const ringRecord = obj<RingRecord>({ index: count, width: num, earlyWidth: num, cells: count, births: count, stress: num })

const tissueSeason = obj<TissueSeason>({ year: num, phase: num, dormant: bool })

export const tissueState = obj<TissueState>({
  t: num,
  files: arr(radialFile, 64),
  rings: arr(ringRecord, 100_000),
  divisions: count,
  calendar: defaulted(nullable(tissueSeason), null),
  ringOffset: defaulted(int(-1_000_000, 1_000_000), 0),
})

// --- soil slice ---------------------------------------------------------------

const soilNodule = obj<SoilNodule>({
  id: count,
  col: int(0, SOIL_COLS - 1),
  row: int(0, SOIL_ROWS - 1),
  mineral: oneOf<SoilMineral>({ silica: true, calcite: true }),
  radius: num,
  bornAt: num,
  rooted: bool,
  jx: num,
  jz: num,
})

const cells = f64(SOIL_CELLS)
const columns = f64(SOIL_COLS)

export const soilState = obj<SoilState>({
  t: num,
  temperature: num,
  water: cells,
  silica: cells,
  calcium: cells,
  exchange: cells,
  cementSilica: cells,
  cementCalcite: cells,
  roots: cells,
  rootFront: columns,
  rootReach: columns,
  rootDepth: num,
  blockedAt: nullable(num),
  nodules: arr(soilNodule, 4096),
  nextId: count,
  rng: rngState,
  demand: num,
  uptake: num,
  uptakeField: cells,
  evaporation: num,
  drainage: num,
  supply: num,
  nutrient: num,
  pco2: num,
  leachedSilica: num,
  leachedCalcium: num,
})

// --- the bed --------------------------------------------------------------------

/** An individual id: short, printable. */
export const individualId = str(32)

const ecoPlant = obj<EcoPlant>({
  light: range(0, 1),
  lightMean: range(0, 1),
  supply: range(0, 1),
  nutrient: range(0, 1),
  reach: range(0, 1e9),
  demand: range(0, 1e9),
  rootDepth: range(0, 10),
  reserve: range(0, 1),
  lifespan: range(0, 1e6),
  ripe: bool,
  offspring: count,
  parent: nullable(individualId),
  generation: count,
})

/**
 * An individual as saved. In an ecosystem most slices have never been looked at, so they are what
 * `createSoilState` gives: only its nodule seed is written.
 */
export type SavedIndividual = Omit<Individual, 'soil'> & { soil: SoilState | { fresh: number } }

export const individual = obj<SavedIndividual>({
  id: individualId,
  seed: u32,
  x: num,
  z: num,
  yaw: num,
  age: num,
  species: speciesId,
  height: num,
  biomass: num,
  waterStatus: num,
  nutrientStatus: num,
  stomata: range(0, 1),
  growthRate: num,
  lsystemProgress: range(0, 1000),
  phenology: defaulted(phenologyState, IN_LEAF),
  tissue: tissueState,
  soil: (v, p) => (typeof v === 'object' && v !== null && 'fresh' in v ? obj<{ fresh: number }>({ fresh: rngState })(v, p) : soilState(v, p)),
  eco: optional(ecoPlant),
})

// --- the ecosystem ------------------------------------------------------------------

const soilGrid: Guard<SoilGrid> = (v, p) => {
  const g = obj<SoilGrid>({ nx: int(4, GARDEN_GRID.nx), nz: int(1, GARDEN_GRID.nz), nk: int(1, GARDEN_GRID.nk) })(v, p)
  if (g.nx % 4 !== 0) throw new SnapshotError(`${p}.nx: expected a multiple of 4`)
  return g
}

const seed = obj<Seed>({
  n: count,
  species: speciesId,
  seed: u32,
  parent: individualId,
  generation: count,
  x: range(-100, 100),
  z: range(-100, 100),
  day: num,
})

const lifeEvent = obj<LifeEvent>({
  day: num,
  id: individualId,
  species: speciesId,
  what: oneOf<LifeEvent['what']>({ born: true, sown: true, starved: true, old: true, withered: true, felled: true }),
  parent: optional(individualId),
})

/** The ecosystem as saved. The last step's uptake is only a picture and comes back with the next one. */
export type SavedEcosystem = Omit<EcosystemState, 'fields'> & { fields: Pick<EcosystemState['fields'], 'water' | 'solute'> }

export const ecosystemState: Guard<SavedEcosystem> = (v, p) => {
  const grid = soilGrid((v as { grid?: unknown } | null)?.grid, `${p}.grid`)
  const cells = gridCells(grid)
  return obj<SavedEcosystem>({
    grid: soilGrid,
    seed: u32,
    fields: obj<SavedEcosystem['fields']>({ water: f32(cells, 0, 2), solute: f32(cells, 0, 1e6) }),
    forcing: obj<SoilForcing>({ rain: range(0, 1e4), drying: range(0, 1e3), temperature: range(-60, 70) }),
    tick: int(0, 6),
    settled: count,
    nextId: count,
    shed: count,
    seedBank: arr(seed, MAX_SEED_BANK),
    births: count,
    deaths: count,
    log: arr(lifeEvent, MAX_LOG),
    census: arr(obj<CensusRecord>({ day: count, counts: tuple(count, SPECIES_IDS.length) }), MAX_CENSUS),
  })(v, p)
}

const limitingFactor = oneOf<LimitingFactor>({
  cold: true,
  heat: true,
  dark: true,
  drought: true,
  stomatal: true,
  wind: true,
  nutrient: true,
  dormant: true,
  none: true,
})

export const dayTally = obj<DayTally>({
  steps: int(0, STEPS_PER_DAY - 1),
  weather,
  plantSteps: int(0, STEPS_PER_DAY - 1),
  growth: num,
  brightest: num,
  limiting: limitingFactor,
})

export const historyRecord = obj<HistoryRecord>({
  day: count,
  id: individualId,
  species: speciesId,
  seed: u32,
  lsystemProgress: range(0, 1000),
  height: num,
  waterStatus: num,
  biomass: nullable(num),
  nutrientStatus: nullable(num),
  weather: nullable(weather),
  growth: nullable(num),
  limiting: nullable(limitingFactor),
  phenology: optional(phenologyState),
})

export const history = arr(historyRecord, HISTORY_CAPACITY)

export const plantOrigin = obj<PlantOrigin>({ species: speciesId, soilProfile: soilProfileId, weather, climate: optional(climateState), ecosystem: optional(bool) })

const journalEntry: Guard<JournalEntry> = (v, p) => {
  const kind = (v as { kind?: unknown } | null)?.kind
  switch (kind) {
    case 'weather':
      return obj<Extract<JournalEntry, { kind: 'weather' }>>({ kind: literal('weather'), step: count, weather })(v, p)
    case 'climate':
      return obj<Extract<JournalEntry, { kind: 'climate' }>>({ kind: literal('climate'), step: count, settings: climateSettings })(v, p)
    case 'species':
      return obj<Extract<JournalEntry, { kind: 'species' }>>({ kind: literal('species'), step: count, species: speciesId })(v, p)
    case 'focus':
      return obj<Extract<JournalEntry, { kind: 'focus' }>>({ kind: literal('focus'), step: count, id: individualId })(v, p)
    case 'replant':
      return obj<Extract<JournalEntry, { kind: 'replant' }>>({ kind: literal('replant'), step: count, species: speciesId })(v, p)
    case 'soil':
      return obj<Extract<JournalEntry, { kind: 'soil' }>>({ kind: literal('soil'), step: count, soilProfile: soilProfileId })(v, p)
    case 'ecosystem':
      return obj<Extract<JournalEntry, { kind: 'ecosystem' }>>({ kind: literal('ecosystem'), step: count, on: bool })(v, p)
    case 'remove':
      return obj<Extract<JournalEntry, { kind: 'remove' }>>({ kind: literal('remove'), step: count, id: individualId })(v, p)
    case 'sow':
      return obj<Extract<JournalEntry, { kind: 'sow' }>>({ kind: literal('sow'), step: count, species: speciesId, x: num, z: num })(v, p)
    case 'water':
      return obj<Extract<JournalEntry, { kind: 'water' }>>({ kind: literal('water'), step: count, x: num, z: num, pours: count })(v, p)
    default:
      return oneOf<PlantEvent['kind']>({ weather: true, climate: true, species: true, focus: true, replant: true, soil: true, ecosystem: true, remove: true, sow: true, water: true })(kind, `${p}.kind`) as never
  }
}

/** Most journal entries a snapshot may carry (a long session of slider drags is a few thousand). */
export const MAX_JOURNAL_EVENTS = 200_000

export const journal: Guard<PlantJournal> = (v, p) => {
  const j = obj<PlantJournal>({ origin: plantOrigin, events: arr(journalEntry, MAX_JOURNAL_EVENTS) })(v, p)
  for (let i = 1; i < j.events.length; i++) {
    if (j.events[i].step < j.events[i - 1].step) throw new SnapshotError(`${p}.events[${i}]: steps go backwards`)
  }
  return j
}

// --- gem --------------------------------------------------------------------------

const vec3: Guard<Vec3> = tuple(num, 3) as Guard<Vec3>

export const geology = obj<GeologyState>({
  temperature: range(-273, 5000),
  pressure: range(0, 1000),
  saturation: range(0, 100),
  impurity: range(0, 1),
})

const nucleus = obj<Nucleus>({ id: count, pos: vec3, axis: vec3, spin: num, radius: num, vigor: num, bornAt: num })

const growthZone = obj<GrowthZone>({
  age: num,
  h: arr(num, 64),
  radius: num,
  layer: num,
  temperature: num,
  pressure: num,
  saturation: num,
  impurity: num,
})

export const crystalState = obj<CrystalState>({
  age: num,
  h: arr(num, 64),
  nuclei: arr(nucleus, 4096),
  zones: arr(growthZone, 1024),
  rng: rngState,
  nextId: count,
  nucleationDebt: num,
  velocity: num,
  radialRate: num,
  layerFront: num,
  layersDeposited: num,
  peakTemperature: num,
  status: oneOf<CrystalStatus>({
    growing: true,
    dissolving: true,
    equilibrium: true,
    unstable: true,
    resorbing: true,
    mature: true,
  }),
})
