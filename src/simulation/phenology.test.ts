import { describe, expect, it } from 'vitest'
import { calendarDate, climateWeather, createClimate, seasonOf, stepClimate, type ClimatePresetId, type SeasonInput } from './climate'
import { IN_LEAF, leafArea, plantedPhenology, seasonalGrowth, stepPhenology, type PhenologyState, type PhenoStage } from './phenology'
import { nextPhenologyEvent } from './phenologyForecast'
import { SPECIES_PHYSIOLOGY, growthFactors } from './physiology'
import { applyPlantEvent, createPlantSession, stepSession, STEPS_PER_DAY } from './plantSession'
import type { SpeciesId } from './species'
import { stemMetrics } from './TissueGrowth'

const SPECIES = Object.keys(SPECIES_PHYSIOLOGY) as SpeciesId[]
const STEP = 1 / STEPS_PER_DAY

interface Change {
  stage: PhenoStage
  day: number
}

/** The stages one plant goes through under a climate, without growing the plant itself. */
function life(species: SpeciesId, days: number, preset: ClimatePresetId = 'temperate', seed = 20260401): { changes: Change[]; end: PhenologyState } {
  const spec = SPECIES_PHYSIOLOGY[species].phenology
  let c = createClimate({ preset, seed })
  let s = plantedPhenology(spec, seasonOf(c))
  const changes: Change[] = [{ stage: s.stage, day: c.day }]
  for (let i = 0; i < days * STEPS_PER_DAY; i++) {
    c = stepClimate(c, STEP)
    s = stepPhenology(s, spec, seasonOf(c)!, climateWeather(c).temperature, STEP)
    if (s.stage !== changes[changes.length - 1].stage) changes.push({ stage: s.stage, day: c.day })
  }
  return { changes, end: s }
}

const stages = (l: { changes: Change[] }) => l.changes.map((c) => c.stage)

describe('a year in the temperate climate', () => {
  it('takes the oak through buds, leaves, catkins, autumn and a dormant winter, twice', () => {
    const oak = life('oak', 690)
    const year = ['dormant', 'budbreak', 'vegetative', 'flowering', 'vegetative', 'senescing']
    expect(stages(oak)).toEqual([...year, ...year, 'dormant'])
    const on = (n: number) => ((oak.changes[n].day % 365) + 365) % 365
    expect(on(1)).toBeGreaterThan(95) // buds open in April
    expect(on(1)).toBeLessThan(130)
    expect(on(5)).toBeGreaterThan(260) // and it turns in October
    expect(on(5)).toBeLessThan(300)
    expect(on(6)).toBeLessThan(345) // bare by December
  })

  it('has the sunflower bloom once in summer, wither and die for good', () => {
    const l = life('sunflower', 500)
    expect(stages(l)).toEqual(['vegetative', 'flowering', 'senescing', 'dead'])
    expect(calendarDate(l.changes[1].day)).toMatch(/Jun|Jul/)
    expect(l.end.shed).toBeLessThan(0.5) // the withered leaves hang on
  })

  it('has the rose bloom in early summer, after the oak', () => {
    const rose = life('rose', 365)
    const oak = life('oak', 365)
    const bloom = (l: typeof rose) => l.changes.find((c) => c.stage === 'flowering')!.day
    expect(bloom(rose)).toBeGreaterThan(bloom(oak) - 10)
    expect(calendarDate(bloom(rose))).toMatch(/May|Jun/)
  })

  it('keeps ivy, fern and bamboo green: ivy flowers as the days shorten, the others never', () => {
    for (const species of ['ivy', 'fern', 'bamboo'] as const) {
      const l = life(species, 730)
      expect(l.end.leaf).toBe(1)
      expect(l.end.senescence).toBe(0)
      expect(l.end.shed).toBe(0)
      expect(stages(l).filter((s) => s !== 'vegetative' && s !== 'flowering')).toEqual([])
    }
    const ivy = life('ivy', 730).changes.filter((c) => c.stage === 'flowering')
    expect(ivy).toHaveLength(2) // once each autumn
    for (const c of ivy) expect(calendarDate(c.day)).toMatch(/Sep|Oct/)
    expect(stages(life('fern', 365))).toEqual(['vegetative'])
  })
})

describe('other climates', () => {
  it.each(['temperate', 'mediterranean', 'continental'] as const)('the oak wakes after its first winter (%s)', (preset) => {
    const l = life('oak', 430, preset)
    const firstWinter = l.changes.filter((c) => c.stage === 'dormant' && c.day > 200)[0]
    expect(firstWinter).toBeDefined()
    expect(l.changes.some((c) => c.stage === 'budbreak' && c.day > firstWinter.day)).toBe(true)
  })

  it('the oak never turns where the days hardly change', () => {
    expect(stages(life('oak', 400, 'tropical'))).not.toContain('senescing')
  })
})

describe('stepPhenology', () => {
  const oak = SPECIES_PHYSIOLOGY.oak.phenology
  const winter: SeasonInput = { photoperiod: 8.5, shortening: false, normal: 3, ringYear: 1, ringPhase: -0.2 }

  it('needs its winter before warmth can wake it', () => {
    let s: PhenologyState = { ...IN_LEAF, stage: 'dormant', leaf: 0, shed: 1, senescence: 1 }
    for (let i = 0; i < 100; i++) s = stepPhenology(s, oak, winter, 20, 1) // a warm winter
    expect(s.stage).toBe('dormant')
    expect(s.gdd).toBe(0)
    for (let i = 0; i < oak.chillDays; i++) s = stepPhenology(s, oak, winter, 2, 1)
    for (let i = 0; i < 10; i++) s = stepPhenology(s, oak, winter, 20, 1)
    expect(s.stage).toBe('budbreak')
  })

  it('does not mutate its input, and leaves a dead plant alone', () => {
    const s = Object.freeze({ ...IN_LEAF })
    expect(stepPhenology(s, oak, winter, 15, 1)).not.toBe(s)
    const dead: PhenologyState = { ...IN_LEAF, stage: 'dead' }
    expect(stepPhenology(dead, oak, winter, 15, 1)).toBe(dead)
  })

  it('changes nothing for a plant in full leaf, and stops growth when dormant', () => {
    expect(seasonalGrowth(IN_LEAF)).toBe(1)
    expect(leafArea(IN_LEAF)).toBe(1)
    const good = { temperature: 22, light: 0.8, wind: 1, humidity: 0.6 }
    const active = growthFactors(SPECIES_PHYSIOLOGY.oak, good, 1, 1)
    expect(growthFactors(SPECIES_PHYSIOLOGY.oak, good, 1, 1, IN_LEAF)).toEqual(active)
    const resting = growthFactors(SPECIES_PHYSIOLOGY.oak, { ...good, temperature: -10 }, 1, 1, { ...IN_LEAF, stage: 'dormant', leaf: 0 })
    expect(resting.rate).toBe(0)
    expect(resting.limiting).toBe('dormant') // not "cold": warmth alone would not help
  })

  it('plants a bare oak in early spring and a leafy one in summer', () => {
    const at = (day: number) => plantedPhenology(oak, seasonOf(createClimate({ day }))).stage
    expect(at(90)).toBe('dormant')
    expect(at(180)).toBe('vegetative')
    expect(plantedPhenology(oak, null)).toBe(IN_LEAF)
    expect(plantedPhenology(SPECIES_PHYSIOLOGY.ivy.phenology, seasonOf(createClimate({ day: 10 })))).toBe(IN_LEAF)
  })
})

describe('nextPhenologyEvent', () => {
  it('says what comes next and about when', () => {
    for (const species of SPECIES) {
      const real = life(species, 365)
      const c = createClimate()
      const next = nextPhenologyEvent(SPECIES_PHYSIOLOGY[species].phenology, plantedPhenology(SPECIES_PHYSIOLOGY[species].phenology, seasonOf(c)), c)
      if (real.changes.length < 2) {
        expect(next).toBeNull()
        continue
      }
      expect(next!.stage).toBe(real.changes[1].stage)
      expect(Math.abs(next!.inDays - (real.changes[1].day - c.day))).toBeLessThan(21)
    }
  })

  it('has nothing to say of a dead plant or without seasons', () => {
    const c = createClimate()
    expect(nextPhenologyEvent(SPECIES_PHYSIOLOGY.sunflower.phenology, { ...IN_LEAF, stage: 'dead' }, c)).toBeNull()
    expect(nextPhenologyEvent(SPECIES_PHYSIOLOGY.oak.phenology, IN_LEAF, { ...c, manual: true })).toBeNull()
  })
})

describe('the bed through the years', () => {
  /** A bed of only these species, planted at `day` (six plants for two years is a slow test). */
  function bed(species: SpeciesId[], day?: number) {
    const climate = createClimate(day === undefined ? {} : { day })
    const s = createPlantSession({ species: 'oak', soilProfile: 'loam', weather: climateWeather(climate), climate })
    return { ...s, plot: s.plot.filter((p) => species.includes(p.species) && (p.id === s.focusId || p.species !== 'oak')) }
  }

  it('grows one ring a year, each ending in latewood', () => {
    // a run starts in April and the wood year turns in December: after n years, n rings are closed
    let s = bed(['oak'])
    for (let y = 1; y <= 2; y++) {
      for (let i = 0; i < 365 * STEPS_PER_DAY; i++) s = stepSession(s)
      expect(stemMetrics(s.tissue).ringsComplete).toBe(y)
      expect(s.tissue.rings.map((r) => r.index)).toEqual(Array.from({ length: y + 1 }, (_, i) => i))
    }
    for (const r of s.tissue.rings.slice(0, 2)) {
      expect(r.width).toBeGreaterThan(0)
      expect(r.earlyWidth).toBeGreaterThan(0.1 * r.width)
      expect(r.earlyWidth).toBeLessThan(0.9 * r.width)
    }
    // going back to hand-set weather opens no ring by itself
    const manual = applyPlantEvent(s, { kind: 'climate', settings: { ...s.climate, manual: true } })
    expect(stemMetrics(stepSession(manual).tissue).ringsComplete).toBe(2)
  }, 30_000)

  it('stops the oak in winter while the ivy goes on, and a bare oak hardly drinks', () => {
    let s = bed(['oak', 'ivy'], 330)
    const of = (sp: SpeciesId) => s.plot.find((p) => p.species === sp)!
    const [oak, ivy] = [of('oak').height, of('ivy').height]
    expect(of('oak').phenology.stage).toBe('dormant')
    for (let i = 0; i < 40 * STEPS_PER_DAY; i++) s = stepSession(s)
    expect(of('oak').height).toBe(oak)
    expect(of('oak').growthRate).toBe(0)
    expect(of('oak').soil.demand).toBe(0)
    expect(of('ivy').height).toBeGreaterThan(ivy)
  })
})
