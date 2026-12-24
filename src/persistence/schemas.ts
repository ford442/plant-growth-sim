/**
 * Guards for the plant and gem sections of a snapshot (the parasite one lives in its
 * lazy chunk, `modes/parasite/persist.ts`). Each `obj<…>` is checked against the state
 * interface it guards, so a field added to `SoilState`, `TissueState`, `CrystalState`…
 * is a compile error here until it is listed.
 *
 * What the seasons added (phenology, the climate, the wood's calendar) reads as "there were
 * none" when it is absent, so saves and links from before them open as they were.
 */
import type { CrystalState, CrystalStatus, GrowthZone, Nucleus } from '../simulation/CrystalGrowth'
import type { Vec3 } from '../simulation/CrystalHabit'
import type { GemstoneId, GeologyState } from '../simulation/GemstonePresets'
import { CLIMATE_PRESET_IDS, type ClimateOffsets, type ClimatePresetId, type ClimateSettings, type ClimateState } from '../simulation/climate'
import { IN_LEAF, type PhenologyState, type PhenoStage } from '../simulation/phenology'
import type { Individual } from '../simulation/plot'
import type { HistoryRecord, JournalEntry, PlantJournal, PlantOrigin } from '../simulation/plantSession'
import { HISTORY_CAPACITY } from '../simulation/plantSession'
import {
  SOIL_CELLS,
  SOIL_COLS,
  SOIL_ROWS,
  type SoilMineral,
  type SoilNodule,
  type SoilProfileId,
  type SoilState,
} from '../simulation/SoilField'
import type { SpeciesId } from '../simulation/species'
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
import type { WeatherState } from '../stores/simStore'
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

export const individual = obj<Individual>({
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
  growthRate: num,
  lsystemProgress: range(0, 1000),
  phenology: defaulted(phenologyState, IN_LEAF),
  tissue: tissueState,
  soil: soilState,
})

export const historyRecord = obj<HistoryRecord>({
  day: count,
  id: individualId,
  species: speciesId,
  seed: u32,
  lsystemProgress: range(0, 1000),
  height: num,
  waterStatus: num,
  weather,
  phenology: optional(phenologyState),
})

export const history = arr(historyRecord, HISTORY_CAPACITY)

export const plantOrigin = obj<PlantOrigin>({ species: speciesId, soilProfile: soilProfileId, weather, climate: optional(climateState) })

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
    default:
      return oneOf({ weather: true, climate: true, species: true, focus: true, replant: true, soil: true })(kind, `${p}.kind`) as never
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
