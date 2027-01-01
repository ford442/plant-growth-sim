/**
 * Births and deaths (pure): seeds leave their parents, travel, wait in the ground, and some of
 * them come up; plants starve, age or finish their one summer.
 *
 * All chance is a counter-based draw from the ecosystem's root seed and an ordinal (the seed's
 * number, the day), as in the climate and the leaves: nothing has memory, so a run is a function
 * of its root seed and its inputs. A newborn's own seed comes from its parent's and its place
 * among that parent's offspring, so the whole family tree follows from the first bed.
 */
import { clamp01, smoothstep } from '../color'
import type { SeasonInput } from '../climate'
import { hash01 } from '../LSystem'
import { DAYS_PER_YEAR, dayOfYear } from '../solar'
import type { SpeciesId } from '../species'
import type { Individual } from '../individual'
import { phenotypeOf } from '../phenotype'
import type { SpeciesPhysiology } from '../physiology'
import type { SpeciesEcology } from './member'
import { MAX_SOIL_PLANTS } from './soilKernel'
import { GARDEN_RADIUS } from './volume'

/** Most plants the bed holds. At the cap seeds wait in the ground for a gap. */
export const POPULATION_CAP = MAX_SOIL_PLANTS
/** Most seeds in the ground; the oldest rot first. */
export const MAX_SEED_BANK = 240
/** No seedling comes up closer than this to a stem, m. */
export const STEM_SPACING = 0.45
/** Days a withered annual stands before it is gone. */
const STANDING_DEAD_DAYS = 45

/** A seed in the ground. */
export interface Seed {
  /** Number of the seed in this ecosystem: what its draws are indexed by. */
  n: number
  species: SpeciesId
  /** The plant it will be. */
  seed: number
  parent: string
  generation: number
  x: number
  z: number
  /** Climate day it landed. */
  day: number
}

const STREAM = { angle: 11, distance: 12, sprout: 13, wind: 14 } as const

/** Uniform [0, 1) for one stream and index of the ecosystem's chance. */
export function chance(seed: number, stream: number, index: number): number {
  return hash01((Math.imul(seed, 0x9e3779b1) + Math.imul(stream, 0x5bd1e995) + index) | 0)
}

/** The seed of a plant's `ordinal`-th child. Never 0 (that is "no seed"). */
export function childSeed(parent: number, ordinal: number): number {
  let h = Math.imul(parent ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(ordinal + 1, 0xc2b2ae35)
  h ^= h >>> 15
  h = Math.imul(h, 0x2c1b3c6d)
  h ^= h >>> 13
  return h >>> 0 || 1
}

// ---------------------------------------------------------------------------
// Seeds
// ---------------------------------------------------------------------------

/** Does the calendar cross day-of-year `on` during the day that ends at `day`? */
const crosses = (day: number, on: number) => Math.floor(dayOfYear(day - 0.5)) === on

/** Is this the day the plant lets its seeds go? */
export function releases(p: Individual, day: number): boolean {
  const { ecology: e, physiology } = phenotypeOf(p)
  if (p.biomass < e.maturity || p.phenology.stage === 'dead') return false
  // a plant that flowers has nothing to shed until it has
  if (physiology.phenology.flowering !== null && !p.eco!.ripe) return false
  return e.releaseDay === null || crosses(day, e.releaseDay)
}

/** How many seeds: in proportion to the size of the plant and what it has in reserve. */
export function seedCount(p: Individual): number {
  const e = phenotypeOf(p).ecology
  return Math.min(e.maxSeeds, Math.floor(e.seedsPerBiomass * p.biomass * p.eco!.reserve))
}

/** Where seed number `n` comes down, relative to the stem, m. `wind` in m/s. */
export function disperse(root: number, n: number, e: SpeciesEcology, height: number, wind: number): [number, number] {
  const [u, v] = [chance(root, STREAM.angle, n), chance(root, STREAM.distance, n)]
  let angle = 2 * Math.PI * u
  let r: number
  switch (e.dispersal) {
    case 'gravity': // a Rayleigh throw: most land a little way off, none underneath
      r = e.distance * (0.4 + 0.3 * height) * Math.sqrt(-2 * Math.log(1 - v))
      break
    case 'wind': // carried down the prevailing wind, further the higher they start and the harder it blows
      angle = 2 * Math.PI * chance(root, STREAM.wind, 0) + (u - 0.5) * 1.3 * Math.PI
      r = -Math.log(1 - v) * e.distance * (0.5 + 0.5 * height) * (0.4 + 0.25 * Math.min(wind, 12))
      break
    case 'animal':
      r = 0.4 - Math.log(1 - v) * e.distance
      break
    case 'rhizome':
      r = e.distance * (0.6 + 0.8 * v)
  }
  return [Math.cos(angle) * r, Math.sin(angle) * r]
}

/** The seeds `p` sends out today that land in the bed. `n` is the number of the first. */
export function shedSeeds(root: number, n: number, p: Individual, wind: number, day: number): Seed[] {
  const seeds: Seed[] = []
  const { ecology } = phenotypeOf(p)
  for (let i = 0; i < seedCount(p); i++) {
    const [dx, dz] = disperse(root, n + i, ecology, p.height, wind)
    const [x, z] = [p.x + dx, p.z + dz]
    if (Math.hypot(x, z) > GARDEN_RADIUS) continue
    seeds.push({ n: n + i, species: p.species, seed: childSeed(p.seed, p.eco!.offspring + i), parent: p.id, generation: p.eco!.generation + 1, x, z, day })
  }
  return seeds
}

// ---------------------------------------------------------------------------
// Coming up
// ---------------------------------------------------------------------------

/** Days of spring over which a seed's chance is spread, and the winter it must first lie through. */
const SPRING_DAYS = 50
const REST_DAYS = 60
/** Warmest normal below which nothing germinates, on top of the species' own minimum, °C. */
const SPROUT_WARMTH = 5

/** Could seeds of such a plant come up at this time of the year? */
export function sproutSeason(p: SpeciesPhysiology, season: SeasonInput): boolean {
  return !season.shortening && season.normal >= p.tMin + SPROUT_WARMTH
}

export const seedExpired = (s: Seed, day: number) => day - s.day > (phenotypeOf(s).ecology.seedYears + 0.25) * DAYS_PER_YEAR

const rested = (s: Seed, e: SpeciesEcology, day: number) => e.dispersal === 'rhizome' || day - s.day >= REST_DAYS

/** Chance that a seed on this spot establishes in one spring: moist topsoil × light at the ground. */
export function establishment(e: SpeciesEcology, moisture: number, light: number): number {
  return e.vigour * smoothstep(0.2, 0.45, moisture) * smoothstep(0.4 * e.seedlingLight, 1.6 * e.seedlingLight, clamp01(light))
}

/** Does this seed come up today? `spot` is asked for the ground there only when the draw could succeed. */
export function sprouts(root: number, s: Seed, day: number, season: SeasonInput, spot: () => { moisture: number; light: number; room: boolean }): boolean {
  const { ecology, physiology } = phenotypeOf(s)
  if (!rested(s, ecology, day) || !sproutSeason(physiology, season)) return false
  const u = chance(root, STREAM.sprout, Math.imul(s.n, 1009) + Math.floor(day)) * SPRING_DAYS
  if (u >= ecology.vigour) return false
  const here = spot()
  return here.room && u < establishment(ecology, here.moisture, here.light)
}

// ---------------------------------------------------------------------------
// Dying
// ---------------------------------------------------------------------------

export type DeathCause = 'starved' | 'old' | 'withered' | 'felled'

/** Why this plant dies today, or null. */
export function causeOfDeath(p: Individual): DeathCause | null {
  const e = p.eco!
  if (e.reserve <= 0) return p.phenology.stage === 'dead' ? 'withered' : 'starved'
  if (e.lifespan > 0 && p.age > e.lifespan) return 'old'
  return null
}

/** Reserve a withered plant loses a day, so that it stands for {@link STANDING_DEAD_DAYS} and is then gone. */
export const DECAY_PER_DAY = 1 / STANDING_DEAD_DAYS
