import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { createClimate } from './climate'
import { SPECIES_ECOLOGY } from './ecosystem/member'
import { releases, seedCount, seedExpired, sprouts, type Seed } from './ecosystem/population'
import { phenotypeOf, type PhenotypeDifferences } from './phenotype'
import { SPECIES_PHYSIOLOGY } from './physiology'
import { applyPlantEvent, createPlantSession, stepSession, type PlantSession } from './plantSession'
import { focusPhenotype, type Individual } from './plot'
import { SPECIES_ROOTS } from './SoilField'
import { SPECIES_IDS } from './species'
import { SPECIES_TISSUE } from './TissueGrowth'

describe('phenotypeOf', () => {
  it('is the species itself, the same objects as the tables, for a plant without differences', () => {
    for (const species of SPECIES_IDS) {
      const p = phenotypeOf({ species })
      expect(p.physiology).toBe(SPECIES_PHYSIOLOGY[species])
      expect(p.ecology).toBe(SPECIES_ECOLOGY[species])
      expect(p.roots).toBe(SPECIES_ROOTS[species])
      expect(p.tissue).toBe(SPECIES_TISSUE[species])
      expect(phenotypeOf({ species })).toBe(p)
      expect(phenotypeOf({ species, differences: {} })).toBe(p)
    }
  })

  it('applies differences to their row, leaves the others and the tables alone, and is made once', () => {
    const differences: PhenotypeDifferences = { physiology: { heightMax: 9 } }
    const p = phenotypeOf({ species: 'oak', differences })
    expect(p.physiology).toEqual({ ...SPECIES_PHYSIOLOGY.oak, heightMax: 9 })
    expect(p.ecology).toBe(SPECIES_ECOLOGY.oak)
    expect(SPECIES_PHYSIOLOGY.oak.heightMax).toBe(7)
    expect(phenotypeOf({ species: 'oak', differences })).toBe(p)
    // the same differences on another species are differences from that one
    expect(phenotypeOf({ species: 'rose', differences }).physiology).toEqual({ ...SPECIES_PHYSIOLOGY.rose, heightMax: 9 })
  })
})

const FAIR = { temperature: 20, humidity: 0.5, light: 0.85, precipitation: 0.1, wind: 1.2 }
const session = (ecosystem: boolean) =>
  createPlantSession({ species: 'sunflower', soilProfile: 'loam', weather: FAIR, climate: createClimate({ day: 160 }), ecosystem }, { nx: 8, nz: 8, nk: 8 })

/** The bed with `id`'s plant made different, and another or the same one in focus. */
function bed(ecosystem: boolean, id: string, differences: PhenotypeDifferences | undefined, focus: string): PlantSession {
  const s = session(ecosystem)
  const plot = s.plot.map((p): Individual => (p.id === id ? { ...p, ...{ differences } } : p))
  return applyPlantEvent({ ...s, plot }, { kind: 'focus', id: focus })
}

const run = (s: PlantSession, days: number) => {
  for (let i = 0; i < days * 48; i++) s = stepSession(s)
  return s
}
const plant = (s: PlantSession, id: string) => s.plot.find((p) => p.id === id)!

const { stomata } = SPECIES_PHYSIOLOGY.oak
/** One difference per row, and the number in which the plant should show it. */
const CASES: { what: string; differences: PhenotypeDifferences; shows: (p: Individual) => number; ecosystem?: boolean }[] = [
  { what: 'height', differences: { physiology: { heightRate: 0.06 } }, shows: (p) => p.height },
  { what: 'thirst', differences: { physiology: { droughtFloor: 0.6 } }, shows: (p) => p.biomass },
  { what: 'stomatal sensitivity', differences: { physiology: { stomata: { ...stomata, vpdComfort: 0.2, vpdHalf: 0.3 } } }, shows: (p) => p.stomata },
  { what: 'pace of its water', differences: { physiology: { waterLagDays: 0.5 } }, shows: (p) => p.waterStatus },
  { what: 'development', differences: { physiology: { iterationEveryDays: 3 } }, shows: (p) => p.lsystemProgress },
  { what: 'root depth', differences: { roots: { maxDepth: 0.5 } }, shows: (p) => p.eco?.rootDepth ?? p.soil.rootDepth },
  { what: 'wood', differences: { tissue: { cycleDays: SPECIES_TISSUE.oak.cycleDays / 2 } }, shows: (p) => p.tissue.divisions },
  { what: 'upkeep', differences: { ecology: { respiration: 0.4 } }, shows: (p) => p.eco!.reserve, ecosystem: true },
]

describe('a plant that differs from its species', () => {
  for (const ecosystem of [false, true]) {
    describe(ecosystem ? 'in an ecosystem' : 'on its own slice', () => {
      const DAYS = 3
      const mean = run(bed(ecosystem, 'p1', undefined, 'p0'), DAYS)
      for (const { what, differences, shows } of CASES.filter((c) => ecosystem || !c.ecosystem)) {
        it(`lives by its own numbers, in focus or not: ${what}`, () => {
          const aside = run(bed(ecosystem, 'p1', differences, 'p0'), DAYS)
          const focused = run(bed(ecosystem, 'p1', differences, 'p1'), DAYS)
          expect(shows(plant(aside, 'p1'))).not.toBe(shows(plant(mean, 'p1')))
          // (which slice an ecosystem draws in detail is all the focus may change)
          const life = (p: Individual) => (ecosystem ? { ...p, soil: null } : p)
          expect(life(plant(focused, 'p1'))).toEqual(life(plant(aside, 'p1')))
          expect(focused.height).toBe(plant(focused, 'p1').height)
          // the plants that do not meet it are as they were
          if (!ecosystem) for (const id of ['p0', 'p2', 'p3', 'p4', 'p5']) expect(plant(aside, id), id).toEqual(plant(mean, id))
        })
      }
    })
  }

  it('seeds by its own numbers, and so does its seed', () => {
    const grown = { ...plant(session(true), 'p3'), biomass: 2 } // a fern, which does not have to flower first
    const different = (ecology: PhenotypeDifferences['ecology']) => ({ ...grown, ...{ differences: { ecology } } })
    const day = SPECIES_ECOLOGY.fern.releaseDay! + 0.5
    expect(releases(grown, day)).toBe(false)
    expect(releases(different({ maturity: 1 }), day)).toBe(true)
    expect(seedCount(different({ seedsPerBiomass: 5 }))).toBeGreaterThan(seedCount(grown))

    const seed: Seed = { n: 1, species: 'fern', seed: 7, parent: 'p3', generation: 1, x: 0, z: 0, day: 0 }
    expect(seedExpired(seed, 700)).toBe(true)
    expect(seedExpired({ ...seed, ...{ differences: { ecology: { seedYears: 5 } } } }, 700)).toBe(false)
    const spring = { shortening: false, normal: 20 } as Parameters<typeof sprouts>[3]
    const open = () => ({ moisture: 1, light: 1, room: true })
    const ups = (s: Seed) => Array.from({ length: 200 }, (_, i) => sprouts(3, s, 100 + i, spring, open)).filter(Boolean).length
    expect(ups({ ...seed, ...{ differences: { ecology: { vigour: 10 } } } })).toBeGreaterThan(ups(seed))
  })

  it('is the new species as soon as another is chosen for it, before the bed has heard of it', () => {
    const s = bed(false, 'p0', { physiology: { heightMax: 99 } }, 'p0')
    expect(focusPhenotype(s).physiology.heightMax).toBe(99)
    expect(focusPhenotype(applyPlantEvent(s, { kind: 'species', species: 'oak' }))).toBe(phenotypeOf({ species: 'oak' }))
  })
})

/** Where a species, not a plant, is meant: the shared crown, and what the sowing tool shows before there is a plant. */
const BY_SPECIES = ['src/simulation/ecosystem/canopy.ts', 'src/simulation/ecosystem/gardening.ts']

it('no rule looks a plant up in the species tables', () => {
  const files = ts.sys.readDirectory('src/simulation', ['.ts']).filter((f) => !f.includes('.test.') && !f.includes('/parasite/'))
  const lookups = files.filter((f) => /SPECIES_(PHYSIOLOGY|ECOLOGY|ROOTS|TISSUE)\[|\brootSystem\(/.test((ts.sys.readFile(f) ?? '').replace(/export function rootSystem[\s\S]*?\n}/, '')))
  const short = (f: string) => f.slice(f.indexOf('src/simulation'))
  expect(lookups.map(short).sort()).toEqual([...BY_SPECIES, 'src/simulation/phenotype.ts'].sort())
})
