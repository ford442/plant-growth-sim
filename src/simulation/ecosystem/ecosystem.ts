/**
 * The bed as an ecosystem (pure): one soil, one canopy, births and deaths.
 *
 * Two clocks, both counted in plant steps so a run does not depend on speed or frame rate:
 *
 *  - every plant step ({@link stepMembers}) each plant grows by the same kernel as anywhere else
 *    (`physiology.ts`), under *its* light and on *its* water, and asks the soil for more;
 *  - every {@link ECO_STEPS} plant steps (three hours) {@link settle} runs the shared soil on what
 *    the weather and the plants did in the meantime, hands out the water, recomputes the light at
 *    every plant's leaves, and at midnight sheds seed, brings up seedlings and removes the dead.
 *
 * What a plant gets is held between two settlings. `settle` reads only the state it is given, so
 * the soil step can be run elsewhere: {@link dueSoilStep} says what is wanted, and a
 * {@link SoilEngine} supplies the answer (that is how the WebGPU backend, which can only answer
 * later, fits a synchronous model).
 *
 * The default engine copies the soil before stepping it, so everything here is pure. A session
 * that owns its state (the worker, the store) uses {@link ownedEngine}, which steps it in place.
 */
import { CLIMATE_PRESETS, type ClimateState, type SeasonInput } from '../climate'
import { createIndividual, type Individual } from '../individual'
import { leafArea } from '../phenology'
import { phenotypeOf } from '../phenotype'
import { followSoil, growBy, growthFactors, transpiration } from '../physiology'
import { solarPosition, sunVector } from '../solar'
import type { SoilProfileId } from '../SoilField'
import { SPECIES_IDS, type SpeciesId } from '../species'
import type { WeatherState } from '../weather'
import { canopyField, type CanopyField, type CanopyPlant } from './canopy'
import { createJsKernel } from './kernels/js'
import { createMember, deepenRoots, stepReserve, type EcoPlant } from './member'
import {
  causeOfDeath,
  DECAY_PER_DAY,
  MAX_SEED_BANK,
  POPULATION_CAP,
  releases,
  seedCount,
  seedExpired,
  shedSeeds,
  sprouts,
  STEM_SPACING,
  type DeathCause,
  type Seed,
} from './population'
import { GARDEN_GRID, type SoilBackendId, type SoilGrid, type SoilKernel, type SoilStepParams, type SoilTotals } from './soilKernel'
import {
  airDryness,
  cellLitres,
  createVolume,
  nutrientOf,
  porosityField,
  rootsFor,
  topsoilMoisture,
  volumeParams,
  waterDemand,
  writeRoots,
  type SoilForcing,
  type VolumeFields,
} from './volume'

/** Plant steps (1/48 d) per soil step. */
export const ECO_STEPS = 6
export const ECO_DAYS = ECO_STEPS / 48
const SETTLINGS_PER_DAY = 48 / ECO_STEPS

/** Days between two entries of the census, and how many are kept (40 years). */
export const CENSUS_DAYS = 10
export const MAX_CENSUS = 1460
/** Life events kept for the panel. */
export const MAX_LOG = 24

export interface CensusRecord {
  /** Days since the ecosystem began. */
  day: number
  /** Living plants per species, in the order of `SPECIES_IDS`. */
  counts: number[]
}

export interface LifeEvent {
  /** Climate day. */
  day: number
  id: string
  species: SpeciesId
  /** What happened: it came up, someone sowed it, or how it died. */
  what: 'born' | 'sown' | DeathCause
  parent?: string
}

export interface EcosystemState {
  grid: SoilGrid
  /** Root of all its chance. */
  seed: number
  /** The shared soil. Its stones are derived (`porosityField`), not stored. */
  fields: VolumeFields
  forcing: SoilForcing
  /** Plant steps since the last settling, and settlings so far. */
  tick: number
  settled: number
  nextId: number
  /** Seeds shed so far (the number of the next one), and the ones in the ground. */
  shed: number
  seedBank: Seed[]
  /** Plants that joined the first bed (what was sown counts), and that left. */
  births: number
  deaths: number
  log: LifeEvent[]
  census: CensusRecord[]
}

/** Runs one soil step for {@link settle}. */
export interface SoilEngine {
  readonly backend: SoilBackendId
  step(grid: SoilGrid, fields: VolumeFields, pore: Float32Array, params: SoilStepParams, days: number): { fields: VolumeFields; totals: SoilTotals }
}

const jsKernels = new Map<string, SoilKernel>()
export function jsKernelFor(grid: SoilGrid): SoilKernel {
  const key = `${grid.nx}:${grid.nz}:${grid.nk}`
  let k = jsKernels.get(key)
  if (!k) jsKernels.set(key, (k = createJsKernel(grid)))
  return k
}

/** The reference engine: a copy of the soil, stepped by the js kernel. */
export const PURE_ENGINE: SoilEngine = {
  backend: 'js',
  step(grid, fields, pore, params, days) {
    const next = { water: fields.water.slice(), solute: fields.solute.slice(), uptake: new Float32Array(fields.uptake.length) }
    return { fields: next, totals: jsKernelFor(grid).step({ ...next, pore }, params, days) }
  },
}

/**
 * Steps the arrays it is given **in place** and hands the same object back. For the one session
 * that owns its state: a snapshot taken from it must copy the soil.
 */
export function ownedEngine(kernel: SoilKernel & { adopt?: (f: VolumeFields & { pore: Float32Array }) => VolumeFields }): SoilEngine {
  let owned: VolumeFields | null = null
  let stones: Float32Array | null = null
  return {
    backend: kernel.id,
    step(grid, fields, pore, params, days) {
      if (grid.nx !== kernel.grid.nx || grid.nz !== kernel.grid.nz || grid.nk !== kernel.grid.nk) return PURE_ENGINE.step(grid, fields, pore, params, days)
      if (fields !== owned || pore !== stones) {
        const heap = kernel.adopt?.({ ...fields, pore })
        owned = heap ? { water: heap.water, solute: heap.solute, uptake: heap.uptake } : fields
        stones = pore
      }
      return { fields: owned, totals: kernel.step({ ...owned, pore }, params, days) }
    },
  }
}

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

/** Ids of the first bed's plants are its slots; the ecosystem numbers on from there. */
const nextIdAfter = (plot: readonly Individual[]) => plot.reduce((n, p) => Math.max(n, Number(p.id.slice(1)) + 1 || 0), 0)

export function createEcosystem(plot: readonly Individual[], soilProfile: SoilProfileId, seed: number, grid: SoilGrid = GARDEN_GRID): EcosystemState {
  return {
    grid,
    seed,
    fields: createVolume(grid, soilProfile, seed),
    forcing: { rain: 0, drying: 0, temperature: 18 },
    tick: 0,
    settled: 0,
    nextId: nextIdAfter(plot),
    shed: 0,
    seedBank: [],
    births: 0,
    deaths: 0,
    log: [],
    census: [{ day: 0, counts: countSpecies(plot) }],
  }
}

/** Every plant of a bed that is becoming an ecosystem: its roots are as deep as its own slice had them. */
export const joinEcosystem = (plot: readonly Individual[]): Individual[] =>
  plot.map((p) => ({ ...p, eco: createMember(phenotypeOf(p).ecology, p.seed, { rootDepth: p.soil.rootDepth, supply: p.waterStatus, nutrient: p.nutrientStatus }) }))

/** …and of one that stops being one: each goes back to its own slice, with the roots it has. */
export const leaveEcosystem = (plot: readonly Individual[]): Individual[] =>
  plot.map(({ eco, ...p }) => (eco ? { ...p, soil: { ...p.soil, rootDepth: eco.rootDepth } } : p))

export function countSpecies(plot: readonly Individual[]): number[] {
  const counts = SPECIES_IDS.map(() => 0)
  for (const p of plot) if (p.phenology.stage !== 'dead') counts[SPECIES_IDS.indexOf(p.species)]++
  return counts
}

// ---------------------------------------------------------------------------
// Every plant step
// ---------------------------------------------------------------------------

/** The weather as this plant has it: shaded by its neighbours. */
export const shaded = (weather: WeatherState, eco: EcoPlant | undefined): WeatherState =>
  eco && eco.light < 1 ? { ...weather, light: weather.light * eco.light } : weather

/** Days over which `lightMean` forgets. */
const LIGHT_MEMORY = 4

/** One plant step of one member. The clock passes the plant step; its tissue and slice are stepped by `plot.ts`. */
export function stepMember(ind: Individual, weather: WeatherState, season: SeasonInput | null, days: number): Individual {
  const eco = ind.eco!
  const { physiology, ecology, roots } = phenotypeOf(ind)
  const own = shaded(weather, eco)
  // (at night, half of all steps, the answer is known without asking)
  const rate =
    own.light <= physiology.lightCompensation
      ? 0
      : growthFactors(physiology, own, ind.waterStatus, ind.nutrientStatus, ind.phenology, ind.stomata).rate
  const plant = followSoil(physiology, growBy(physiology, ind, own, rate, days, season), eco, days)
  const dead = ind.phenology.stage === 'dead'
  return {
    ...ind,
    ...plant,
    age: ind.age + days,
    eco: {
      ...eco,
      demand: dead ? 0 : eco.demand + waterDemand(roots, ind.biomass, eco.rootDepth, transpiration(physiology, own, ind.stomata, leafArea(ind.phenology))) * days,
      rootDepth: deepenRoots(eco.rootDepth, roots, rate, days),
      // without a calendar there is no year to survive
      reserve: !season ? eco.reserve : dead ? Math.max(0, eco.reserve - DECAY_PER_DAY * days) : stepReserve(eco.reserve, ecology, rate, weather.temperature, ind.phenology.stage, days),
      ripe: eco.ripe || (plant.phenology.flowered && !ind.phenology.flowered),
    },
  }
}

/** What this plant step adds to the next soil step. */
export function addForcing(f: SoilForcing, weather: WeatherState, dryness: number, days: number): SoilForcing {
  return {
    rain: f.rain + weather.precipitation * 24 * days,
    drying: f.drying + dryness * days,
    temperature: f.temperature + (weather.temperature - f.temperature) * (1 - Math.exp(-days / 2)),
  }
}

export { airDryness }

// ---------------------------------------------------------------------------
// Settling
// ---------------------------------------------------------------------------

/** What {@link settle} needs of the garden around the ecosystem. */
export interface EcoGarden {
  plot: Individual[]
  soilProfile: SoilProfileId
  ecosystem: EcosystemState
  climate?: ClimateState | undefined
  weather: WeatherState
}

export const isDue = (eco: EcosystemState) => eco.tick >= ECO_STEPS

/**
 * The soil step this state is waiting for, or null. `params.roots` is shared scratch: use it (or
 * copy it) before asking again.
 */
export function dueSoilStep(g: EcoGarden): { fields: VolumeFields; pore: Float32Array; params: SoilStepParams; days: number } | null {
  const { ecosystem: eco, plot, soilProfile } = g
  if (!isDue(eco)) return null
  const { grid } = eco
  const roots = rootsFor(grid)
  roots.count = plot.length
  const params = volumeParams(grid, soilProfile, eco.forcing, ECO_DAYS, roots)
  plot.forEach((p, i) => {
    writeRoots(roots, i, grid, { root: phenotypeOf(p).roots, x: p.x, z: p.z, rootDepth: p.eco!.rootDepth })
    // as hard as it takes to meet the demand, if the soil gives what it gave last time
    const { demand, reach } = p.eco!
    roots.pull[i] = demand <= 0 ? 0 : reach > 0 ? Math.min(1, demand / ECO_DAYS / reach) : 1
  })
  return { fields: eco.fields, pore: porosityField(grid, soilProfile, eco.seed), params, days: ECO_DAYS }
}

const canopyPlant = (p: Individual): CanopyPlant => ({
  species: p.species,
  x: p.x,
  z: p.z,
  yaw: p.yaw,
  height: p.height,
  lsystemProgress: p.lsystemProgress,
  leaves: leafArea(p.phenology),
})

/** The fixed sun of hand-set weather, as the scene lights it (`rendering/sky.ts`). */
const STUDIO_SUN: readonly [number, number, number] = [0.524, 0.786, 0.327]

/** Where the light comes from around `day`; null while the sun is down. */
function sunAt(climate: ClimateState | undefined, day: number): readonly [number, number, number] | null {
  if (!climate || climate.manual) return STUDIO_SUN
  const v = sunVector(solarPosition(day, CLIMATE_PRESETS[climate.preset].latitude))
  return v[1] > 0 ? v : null
}

/** `log` with one more event, the oldest dropped. */
export const note = (log: readonly LifeEvent[], e: LifeEvent): LifeEvent[] => [...log.slice(-(MAX_LOG - 1)), e]

/** `plot` and `eco` without a plant, and why it went. */
export function removeMember<T extends { plot: Individual[]; ecosystem: EcosystemState }>(g: T, id: string, cause: DeathCause, day: number): T {
  const p = g.plot.find((q) => q.id === id)
  if (!p) return g
  const eco = g.ecosystem
  return {
    ...g,
    plot: g.plot.filter((q) => q !== p),
    ecosystem: { ...eco, deaths: eco.deaths + 1, log: note(eco.log, { day, id, species: p.species, what: cause }) },
  }
}

/** Midnight: the dead go, the ripe shed, and what the ground lets come up comes up. */
function turnDay(g: EcoGarden, season: SeasonInput, day: number): EcoGarden {
  let next = g
  for (const p of g.plot) {
    const cause = causeOfDeath(p)
    // the last plant's remains stay until something has come up: there is always a plant to look at
    if (cause && next.plot.length > 1) next = removeMember(next, p.id, cause, day)
  }

  let { plot, ecosystem: eco } = next
  let seedBank = eco.seedBank
  let shed = eco.shed
  if (plot.some((p) => releases(p, day))) {
    plot = plot.map((p) => {
      if (!releases(p, day)) return p
      const count = seedCount(p)
      const wind = CLIMATE_PRESETS[g.climate!.preset].wind * g.climate!.offsets.wind
      seedBank = [...seedBank, ...shedSeeds(eco.seed, shed, p, wind, day)]
      shed += count
      return { ...p, eco: { ...p.eco!, ripe: false, offspring: p.eco!.offspring + count } }
    })
  }

  // seeds come up in the order they fell, so an early one can take the spot (or the last place) of a later one
  let canopy: CanopyField | null = null
  const pore = porosityField(eco.grid, g.soilProfile, eco.seed)
  const born: Seed[] = []
  const waiting: Seed[] = []
  for (const s of seedBank) {
    if (seedExpired(s, day)) continue
    const up =
      plot.length + born.length < POPULATION_CAP &&
      sprouts(eco.seed, s, day, season, () => {
        canopy ??= canopyField(plot.map(canopyPlant), sunAt(g.climate, Math.floor(day) + 0.5) ?? STUDIO_SUN)
        return {
          moisture: topsoilMoisture(eco.grid, eco.fields.water, pore, s.x, s.z),
          light: canopy.at(s.x, 0.1, s.z),
          room: [...plot, ...born].every((p) => Math.hypot(p.x - s.x, p.z - s.z) >= STEM_SPACING),
        }
      })
    ;(up ? born : waiting).push(s)
  }
  let { log, nextId } = eco
  if (born.length > 0) {
    plot = [
      ...plot,
      ...born.map((s) => {
        const id = `p${nextId++}`
        log = note(log, { day, id, species: s.species, what: 'born', parent: s.parent })
        const ind = createIndividual({ id, species: s.species, seed: s.seed, x: s.x, z: s.z }, g.soilProfile, season)
        return { ...ind, eco: createMember(phenotypeOf(s).ecology, s.seed, { parent: s.parent, generation: s.generation }) }
      }),
    ]
  }
  eco = { ...eco, seedBank: waiting.slice(-MAX_SEED_BANK), shed, births: eco.births + born.length, log, nextId }
  return { ...next, plot, ecosystem: eco }
}

/**
 * Settle the last three hours: soil, light and, at midnight, births and deaths. Returns the same
 * garden when nothing is due. The plants may be fewer or more afterwards.
 */
export function settle<T extends EcoGarden>(g: T, season: SeasonInput | null, engine: SoilEngine = PURE_ENGINE): T {
  const due = dueSoilStep(g)
  if (!due) return g
  const { grid } = g.ecosystem
  const { fields, totals } = engine.step(grid, due.fields, due.pore, due.params, due.days)

  const day = g.climate && !g.climate.manual ? g.climate.day : g.ecosystem.settled * ECO_DAYS
  const sun = sunAt(g.climate, day + ECO_DAYS / 2)
  const canopy = sun && canopyField(g.plot.map(canopyPlant), sun)
  const litres = cellLitres(grid, g.soilProfile)
  const memory = 1 - Math.exp(-ECO_DAYS / LIGHT_MEMORY)
  const plot = g.plot.map((p, i) => {
    const eco = p.eco!
    const reach = totals.potential[i] * litres
    const asked = eco.demand / ECO_DAYS
    const light = canopy ? canopy.plant(i) : eco.light
    return {
      ...p,
      eco: {
        ...eco,
        light,
        lightMean: canopy ? eco.lightMean + (light - eco.lightMean) * memory : eco.lightMean,
        reach,
        supply: asked > 1e-6 ? Math.min(1, reach / asked) : 1,
        nutrient: nutrientOf(totals.calcium[i]),
        demand: 0,
      },
    }
  })

  const settled = g.ecosystem.settled + 1
  let next: EcoGarden = {
    ...g,
    plot,
    ecosystem: { ...g.ecosystem, fields, forcing: { rain: 0, drying: 0, temperature: g.ecosystem.forcing.temperature }, tick: 0, settled },
  }
  if (settled % SETTLINGS_PER_DAY === 0) {
    if (season) next = turnDay(next, season, day)
    const days = settled / SETTLINGS_PER_DAY
    if (days % CENSUS_DAYS === 0) {
      const census = [...next.ecosystem.census.slice(-(MAX_CENSUS - 1)), { day: days, counts: countSpecies(next.plot) }]
      next = { ...next, ecosystem: { ...next.ecosystem, census } }
    }
  }
  return next as T
}
