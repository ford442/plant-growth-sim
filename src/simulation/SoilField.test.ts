import { describe, expect, it } from 'vitest'
import {
  calciteSolubility,
  CELL_H,
  cellIndex,
  createSoilState,
  geodeGeology,
  HARDPAN,
  largestGeode,
  meanSilicaSaturation,
  noduleLabel,
  rhizospherePco2,
  rootField,
  rootSystem,
  SPECIES_ROOTS,
  silicaSolubility,
  SOIL_CELLS,
  SOIL_COLS,
  SOIL_PROFILE_IDS,
  SOIL_ROWS,
  soilMetrics,
  stepSoil as stepSoilKernel,
  type SoilPlant as FullSoilPlant,
  type SoilProfileId,
  type SoilState,
  type SoilWeather,
} from './SoilField'
import { GEMSTONE_PRESETS, GEOLOGY_RANGES } from './GemstonePresets'
import { deepFreeze, expectNotMutated } from '../testing/deepFreeze'
import { openLeaves } from '../testing/openLeaves'

/** The plant without its leaves' answer: {@link stepSoil} works that out from the weather unless a test says. */
type SoilPlant = Omit<FullSoilPlant, 'transpiration'> & { transpiration?: number }
const stepSoil = (s: SoilState, profile: SoilProfileId, w: SoilWeather, plant: SoilPlant, days: number) =>
  stepSoilKernel(s, profile, w, { transpiration: openLeaves(s, w, days), ...plant }, days)

const DRY: SoilWeather = { temperature: 22, humidity: 0.6, light: 0.85, precipitation: 0, wind: 1.2 }
const RAIN: SoilWeather = { ...DRY, precipitation: 4 }

/**
 * A plant on the soil with the store's coupling (water status follows supply
 * with a 1-day lag, growth = 0.85 light × water), so the soil feels the
 * feedback of its own drought.
 */
function run(
  profile: SoilProfileId,
  days: number,
  weather: (day: number) => SoilWeather,
  init?: (s: SoilState) => SoilState,
): { soil: SoilState; water: number; minWater: number } {
  let soil = createSoilState(profile, SPECIES_ROOTS.sunflower)
  if (init) soil = init(soil)
  let water = 0.85
  let minWater = 1
  let biomass = 0.1
  const dt = 0.1
  for (let day = 0; day < days; day += dt) {
    const growth = 0.85 * water
    const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass, growth, activity: water }
    soil = stepSoil(soil, profile, weather(day), plant, dt)
    water += (soil.supply - water) * (1 - Math.exp(-dt))
    minWater = Math.min(minWater, water)
    biomass += dt * 0.08 * growth
  }
  return { soil, water, minWater }
}

const sum = (a: ArrayLike<number>) => {
  let t = 0
  for (let i = 0; i < a.length; i++) t += a[i]
  return t
}
const wetCycles = (day: number) => (Math.floor(day / 6) % 3 === 0 ? RAIN : DRY)

describe('chemistry', () => {
  it('silica is more soluble when warm; calcite less, and more under root CO₂', () => {
    expect(silicaSolubility(30)).toBeGreaterThan(silicaSolubility(10))
    expect(calciteSolubility(30, 1)).toBeLessThan(calciteSolubility(10, 1))
    expect(calciteSolubility(20, rhizospherePco2(0.8, 1))).toBeGreaterThan(calciteSolubility(20, 1))
    expect(rhizospherePco2(0, 1)).toBe(1)
    expect(rhizospherePco2(0.8, 0)).toBe(1) // a dormant plant does not respire
  })
})

describe('roots', () => {
  const zeros = () => new Float64Array(SOIL_CELLS)

  it('fill the soil down to the front and nowhere below it', () => {
    const { roots, blockedAt } = rootField(rootSystem('sunflower'), 0.9, zeros(), zeros())
    expect(blockedAt).toBeNull()
    const centre = SOIL_COLS / 2
    expect(roots[cellIndex(centre, 0)]).toBeGreaterThan(0.5)
    expect(roots[cellIndex(centre, 5)]).toBeGreaterThan(0) // z = 0.825 m
    for (let row = 6; row < SOIL_ROWS; row++) expect(roots[cellIndex(centre, row)]).toBe(0)
    expect(roots[cellIndex(0, 0)]).toBeLessThan(0.05) // far edge of the slice
  })

  it('shallow rhizome species spread wide, taproots go deep', () => {
    const fern = rootSystem('fern')
    const sunflower = rootSystem('sunflower')
    expect(fern.maxDepth).toBeLessThan(sunflower.maxDepth)
    const wide = rootField(fern, fern.maxDepth, zeros(), zeros()).roots
    const deep = rootField(sunflower, fern.maxDepth, zeros(), zeros()).roots
    expect(wide[cellIndex(3, 0)]).toBeGreaterThan(deep[cellIndex(3, 0)])
  })

  it('cannot cross a hardpan', () => {
    const cem = zeros()
    for (let col = 0; col < SOIL_COLS; col++) cem[cellIndex(col, 4)] = HARDPAN + 0.05
    const { roots, blockedAt } = rootField(rootSystem('sunflower'), 1.8, cem, zeros())
    expect(blockedAt).toBeCloseTo(4 * CELL_H, 10)
    for (let row = 4; row < SOIL_ROWS; row++)
      for (let col = 0; col < SOIL_COLS; col++) expect(roots[cellIndex(col, row)]).toBe(0)
  })

  it('deepen while the plant grows and stall when it does not', () => {
    const s0 = createSoilState('loam', SPECIES_ROOTS.sunflower)
    const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 0.5, growth: 1, activity: 1 }
    const grown = stepSoil(s0, 'loam', RAIN, plant, 5)
    const stalled = stepSoil(s0, 'loam', RAIN, { ...plant, growth: 0 }, 5)
    expect(grown.rootDepth).toBeGreaterThan(s0.rootDepth + 0.2)
    expect(stalled.rootDepth).toBe(s0.rootDepth)
  })

  it('stop at a hardpan even while the plant keeps growing', () => {
    const { soil } = run('loam', 30, () => RAIN, (s) => {
      const cementCalcite = s.cementCalcite.slice()
      for (let col = 0; col < SOIL_COLS; col++) cementCalcite[cellIndex(col, 5)] = 0.7
      return { ...s, cementCalcite }
    })
    expect(soil.blockedAt).toBeCloseTo(5 * CELL_H, 10)
    expect(soil.rootDepth).toBeLessThanOrEqual(5 * CELL_H + CELL_H)
    expect(soil.roots[cellIndex(SOIL_COLS / 2, 8)]).toBe(0)
  })

  it('a crust or hardpan that forms around established roots does not cut them off', () => {
    const s0 = createSoilState('loam', SPECIES_ROOTS.sunflower) // seedling roots reach 0.3 m
    const cementCalcite = s0.cementCalcite.slice()
    for (let col = 0; col < SOIL_COLS; col++) cementCalcite[cellIndex(col, 0)] = 0.7 // evaporite crust
    const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 1, growth: 0.8, activity: 1 }
    const s = stepSoil({ ...s0, cementCalcite }, 'loam', RAIN, plant, 1)
    expect(s.blockedAt).toBeNull()
    expect(s.roots[cellIndex(SOIL_COLS / 2, 1)]).toBeGreaterThan(0.3)
    expect(s.supply).toBe(1)
    // …but it does stop roots spreading sideways under it into new ground
    expect(s.roots[cellIndex(1, 1)]).toBe(0)
  })
})

describe('water', () => {
  it('rain raises a surface cell while a dry spell lowers it', () => {
    const s = deepFreeze(createSoilState('loam', SPECIES_ROOTS.sunflower))
    const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 0.1, growth: 0, activity: 0 }
    const wet = stepSoil(s, 'loam', RAIN, plant, 0.1)
    const dry = stepSoil(s, 'loam', DRY, plant, 0.1)
    const surface = cellIndex(0, 0)
    expect(wet.water[surface]).toBeGreaterThan(s.water[surface])
    expect(dry.water[surface]).toBeLessThan(s.water[surface])
    expectNotMutated(s)
  })

  it('root uptake dries the crown neighborhood, not the unrooted edge', () => {
    const s = deepFreeze(createSoilState('loam', SPECIES_ROOTS.sunflower))
    const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 0.5, growth: 0, activity: 0 }
    const rooted = stepSoil(s, 'loam', DRY, plant, 0.1)
    const unrooted = stepSoil({ ...s, roots: s.roots.map(() => 0) }, 'loam', DRY, plant, 0.1)
    const crown = cellIndex(SOIL_COLS / 2, 0)
    expect(rooted.water[crown]).toBeLessThan(unrooted.water[crown])
    expect(rooted.water[cellIndex(0, 0)]).toBe(unrooted.water[cellIndex(0, 0)])
  })

  it('meets the full demand in wet soil (rain reaches the plant through the soil)', () => {
    const { soil, minWater } = run('loam', 10, () => RAIN)
    expect(soil.supply).toBe(1)
    expect(minWater).toBeGreaterThan(0.85)
  })

  it('a long drought dries the root zone until the roots cannot keep up; rain restores it', () => {
    const dry = run('loam', 90, () => DRY)
    expect(dry.soil.supply).toBeLessThan(0.8)
    expect(soilMetrics(dry.soil).rootZoneMoisture).toBeLessThan(0.3)
    const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 5, growth: 0.5, activity: 0.5 }
    const rained = stepSoil(dry.soil, 'loam', { ...DRY, precipitation: 8 }, plant, 2)
    expect(rained.supply).toBe(1)
  })

  it('no transpiration, no demand, however dry and bright the weather', () => {
    const s = stepSoil(createSoilState('loam', SPECIES_ROOTS.oak), 'loam', DRY, {
      root: SPECIES_ROOTS.oak,
      biomass: 2,
      growth: 0,
      activity: 1,
      transpiration: 0,
    }, 1)
    expect(s.demand).toBe(0)
    expect(s.uptake).toBe(0)
    expect(s.supply).toBe(1)
  })

  it('asks for water in proportion to what the leaves let out', () => {
    const s0 = createSoilState('loam', SPECIES_ROOTS.sunflower)
    const asked = (transpiration: number) => stepSoil(s0, 'loam', DRY, { root: SPECIES_ROOTS.sunflower, biomass: 1, growth: 0, activity: 1, transpiration }, 0.05).demand
    expect(asked(0.3)).toBeGreaterThan(0)
    expect(asked(0.6)).toBeCloseTo(2 * asked(0.3), 9)
  })

  it('rain drains through and leaches solutes out of the bottom', () => {
    const { soil } = run('loam', 15, () => ({ ...RAIN, precipitation: 10 }))
    expect(soil.drainage).toBeGreaterThan(0)
    expect(soil.leachedCalcium).toBeGreaterThan(0)
    expect(soil.leachedSilica).toBeGreaterThan(0)
  })

  it('cemented pores hold less water', () => {
    const s0 = createSoilState('loam', SPECIES_ROOTS.sunflower)
    const cementSilica = s0.cementSilica.slice()
    cementSilica[cellIndex(3, 2)] = 0.6
    const s = stepSoil({ ...s0, cementSilica }, 'loam', { ...RAIN, precipitation: 10 }, {
      root: SPECIES_ROOTS.sunflower,
      biomass: 0.1,
      growth: 0,
      activity: 1,
    }, 1)
    const i = cellIndex(3, 2)
    expect(s.cementSilica[i]).toBeGreaterThan(0.55) // cements are durable
    expect(s.water[i]).toBeLessThanOrEqual(1 - s.cementSilica[i] + 1e-9)
    expect(s.water[cellIndex(4, 2)]).toBeGreaterThan(0.5)
  })
})

describe('uptake sink field', () => {
  const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 2, growth: 0.6, activity: 0.8 }
  const centroid = (s: SoilState) => {
    let w = 0
    let z = 0
    for (let i = 0; i < SOIL_CELLS; i++) {
      w += s.uptakeField[i]
      z += s.uptakeField[i] * (Math.floor(i / SOIL_COLS) + 0.5) * CELL_H
    }
    return z / w
  }

  it('is a map of where the roots drew the uptake from: it adds up to the reported uptake', () => {
    const { soil } = run('loam', 20, () => DRY)
    expect(soil.uptakeField).toHaveLength(SOIL_CELLS)
    const total = sum(soil.uptakeField)
    expect(total).toBeGreaterThan(0)
    // `uptake` is per m² under the canopy; the field is per cell, so it is that × the canopy width in columns
    const canopyCols = total / soil.uptake
    expect(canopyCols).toBeGreaterThanOrEqual(1)
    expect(canopyCols).toBeLessThanOrEqual(SOIL_COLS)
  })

  it('sits in the root zone and nowhere else', () => {
    const { soil } = run('loam', 25, () => DRY)
    for (let i = 0; i < SOIL_CELLS; i++) {
      expect(soil.uptakeField[i]).toBeGreaterThanOrEqual(0)
      expect(Number.isFinite(soil.uptakeField[i])).toBe(true)
      if (soil.roots[i] <= 0) expect(soil.uptakeField[i]).toBe(0)
    }
    // the taproot's column draws harder than a lateral one at the same depth
    const stem = cellIndex(SOIL_COLS / 2, 1)
    const edge = cellIndex(SOIL_COLS / 2 + 5, 1)
    expect(soil.uptakeField[stem]).toBeGreaterThan(soil.uptakeField[edge])
  })

  it('follows the water: roots draw from deeper, wetter soil once the topsoil dries', () => {
    const wet = createSoilState('loam', SPECIES_ROOTS.sunflower)
    const advanced = stepSoil(wet, 'loam', DRY, { ...plant, growth: 1 }, 40) // grow roots first
    const moist = stepSoil(advanced, 'loam', DRY, plant, 0.1)
    const water = advanced.water.slice()
    for (let row = 0; row < 5; row++) for (let col = 0; col < SOIL_COLS; col++) water[cellIndex(col, row)] = 0.12
    const dried = stepSoil({ ...advanced, water }, 'loam', DRY, plant, 0.1)
    expect(centroid(dried)).toBeGreaterThan(centroid(moist) + 0.1)
    // and the cells that were dried out give up (almost) nothing
    expect(sum(dried.uptakeField.slice(0, 5 * SOIL_COLS))).toBeLessThan(0.05 * sum(dried.uptakeField))
  })

  it('is zero when the plant is not transpiring', () => {
    const s = stepSoil(createSoilState('loam', SPECIES_ROOTS.oak), 'loam', { ...DRY, light: 0 }, { ...plant, root: SPECIES_ROOTS.oak }, 1)
    expect(sum(s.uptakeField)).toBe(0)
  })

  it('thins out in a drought: the same plant draws less from soil that cannot give it', () => {
    const wet = run('loam', 60, () => RAIN).soil
    const dry = run('loam', 60, () => DRY).soil
    expect(wet.supply).toBe(1)
    expect(dry.supply).toBeLessThan(wet.supply)
    expect(sum(dry.uptakeField)).toBeLessThan(sum(wet.uptakeField))
  })
})

describe('mineral–root interactions', () => {
  it('heavy rain leaches calcium from a poorly buffered ash soil: nutrition falls', () => {
    const { soil } = run('volcanic', 12, () => RAIN)
    expect(soil.nutrient).toBeLessThan(0.85)
    const loam = run('loam', 12, () => RAIN)
    expect(loam.soil.nutrient).toBe(1)
  })

  it('volcanic ash under a drying plant grows silica nodules around the roots, then geodes', () => {
    const { soil } = run('volcanic', 80, () => DRY)
    const silica = soil.nodules.filter((n) => n.mineral === 'silica')
    expect(silica.length).toBeGreaterThan(5)
    const rooted = silica.filter((n) => n.rooted).length
    expect(rooted / silica.length).toBeGreaterThan(0.6)
    const geode = largestGeode(soil)
    expect(geode).not.toBeNull()
    expect(noduleLabel(geode!)).toBe('Root-channel geode')
  })

  it('a geode hands Gem mode the conditions of its own history', () => {
    const { soil } = run('volcanic', 80, () => DRY)
    const geode = largestGeode(soil)!
    const lining = geodeGeology(soil, geode, 'volcanic')
    for (const [key, value] of Object.entries(lining)) {
      if (key === 'impurity') continue
      const { min, max } = GEOLOGY_RANGES[key as 'temperature' | 'pressure' | 'saturation']
      expect(value, key).toBeGreaterThanOrEqual(min)
      expect(value, key).toBeLessThanOrEqual(max)
    }
    expect(lining).not.toEqual(GEMSTONE_PRESETS.amethyst.defaults)
    // 22 °C air over 20 °C reference soil
    expect(lining.temperature).toBeCloseTo(GEMSTONE_PRESETS.amethyst.defaults.temperature + 3 * (soil.temperature - 20), 9)
    // a nodule that got as big in half the time saw a stronger brine, one from a poorer soil less iron
    expect(lining.saturation).toBeGreaterThan(1.05)
    const quick = { ...geode, bornAt: soil.t - (soil.t - geode.bornAt) / 2 }
    expect(geodeGeology(soil, quick, 'volcanic').saturation).toBeGreaterThan(lining.saturation)
    expect(geodeGeology(soil, geode, 'loam').impurity).toBeLessThan(lining.impurity)
    // a nodule that never grew, or was only just born, saw a brine at equilibrium
    expect(meanSilicaSaturation(soil, { radius: 0, bornAt: 0 })).toBe(1)
    expect(meanSilicaSaturation(soil, { radius: 5, bornAt: soil.t })).toBe(1)
  })

  it('the loam control stays nodule-free over the same first weeks', () => {
    const { soil } = run('loam', 40, () => DRY)
    expect(soil.nodules.length).toBe(0)
  })

  it('limestone wet/dry cycles precipitate calcite on the roots (rhizoliths) and cement a calcic horizon', () => {
    const { soil } = run('limestone', 110, wetCycles)
    const calcite = soil.nodules.filter((n) => n.mineral === 'calcite')
    expect(calcite.length).toBeGreaterThan(5)
    expect(calcite.some((n) => noduleLabel(n) === 'Rhizolith')).toBe(true)
    expect(Math.max(...soil.cementCalcite)).toBeGreaterThan(0.3)
    // the calcic horizon sits deep, below most of the roots
    const m = soilMetrics(soil)
    expect(m.cementDepth).not.toBeNull()
    expect(m.cementDepth!).toBeGreaterThan(1)
  })

  it('silica stays in solution when the soil is kept wet', () => {
    const { soil } = run('volcanic', 40, () => RAIN)
    expect(soil.nodules.length).toBe(0)
  })
})

describe('purity & determinism', () => {
  it('never mutates its input', () => {
    const s0 = deepFreeze(run('volcanic', 30, () => DRY).soil)
    const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 2, growth: 0.6, activity: 0.8 }
    expect(() => stepSoil(s0, 'volcanic', DRY, plant, 0.3)).not.toThrow()
    expect(() => stepSoil(s0, 'volcanic', RAIN, plant, 0.3)).not.toThrow()
    expectNotMutated(s0) // typed arrays cannot be frozen: compare them byte for byte
  })

  it('returns arrays of its own: none of the result aliases the input or the scratch the step reuses', () => {
    const s0 = createSoilState('volcanic', SPECIES_ROOTS.sunflower)
    const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 2, growth: 0.6, activity: 0.8 }
    const a = stepSoil(s0, 'volcanic', DRY, plant, 0.05)
    const kept = Array.from(a.uptakeField)
    const b = stepSoil(a, 'volcanic', RAIN, plant, 0.05) // reuses the same scratch buffers
    const fields = ['water', 'silica', 'calcium', 'exchange', 'cementSilica', 'cementCalcite', 'roots', 'rootFront', 'rootReach', 'uptakeField'] as const
    for (const f of fields) {
      expect(a[f]).toBeInstanceOf(Float64Array)
      expect(a[f]).not.toBe(s0[f])
      expect(b[f]).not.toBe(a[f])
    }
    expect(Array.from(a.uptakeField)).toEqual(kept)
  })

  it('replays exactly for the same inputs', () => {
    const a = run('volcanic', 50, () => DRY).soil
    const b = run('volcanic', 50, () => DRY).soil
    expect(b.nodules).toEqual(a.nodules)
    expect(b.water).toEqual(a.water)
  })

  it('reproduces the trajectory recorded before the fields became typed arrays (allocation changes must not move the physics)', () => {
    // 40 days at 0.1 d steps, recorded from the `number[]` implementation. Only the arrays and
    // scratch buffers changed in that refactor, so these are exact to rounding.
    const expected = {
      volcanic: { nodules: 3, water: 206.1062458134137, silica: 228.85126749498892, calcium: 109.36404373452383, exchange: 471.2346200066675, cementSi: 3.430863719121254, cementCa: 0, roots: 37.763173342776696, rootDepth: 1.5003426303251526, rng: 1154463644, leachedSilica: 51.1092464291995 },
      limestone: { nodules: 0, water: 294.8832213010326, silica: 60.88385102821643, calcium: 280.0995231820876, exchange: 1106.6425774265538, cementSi: 0, cementCa: 0.224322213780423, roots: 39.18384364081514, rootDepth: 1.5003426303251526, rng: 1322454352, leachedSilica: 128.52235851863819 },
    }
    for (const [profile, weather] of [['volcanic', () => DRY], ['limestone', wetCycles]] as const) {
      const { soil } = run(profile, 40, weather)
      const e = expected[profile]
      expect(soil.nodules.length).toBe(e.nodules)
      expect(soil.rng).toBe(e.rng) // every random draw happened in the same order
      expect(sum(soil.water)).toBeCloseTo(e.water, 9)
      expect(sum(soil.silica)).toBeCloseTo(e.silica, 9)
      expect(sum(soil.calcium)).toBeCloseTo(e.calcium, 9)
      expect(sum(soil.exchange)).toBeCloseTo(e.exchange, 9)
      expect(sum(soil.cementSilica)).toBeCloseTo(e.cementSi, 9)
      expect(sum(soil.cementCalcite)).toBeCloseTo(e.cementCa, 9)
      expect(sum(soil.roots)).toBeCloseTo(e.roots, 9)
      expect(soil.rootDepth).toBeCloseTo(e.rootDepth, 9)
      expect(soil.leachedSilica).toBeCloseTo(e.leachedSilica, 9)
    }
  })

  it('keeps every quantity finite and in range', () => {
    for (const p of SOIL_PROFILE_IDS) {
      const { soil } = run(p, 60, wetCycles)
      for (let i = 0; i < SOIL_CELLS; i++) {
        const cement = soil.cementSilica[i] + soil.cementCalcite[i]
        expect(cement).toBeGreaterThanOrEqual(0)
        expect(cement).toBeLessThanOrEqual(0.93)
        expect(soil.water[i]).toBeGreaterThanOrEqual(0)
        expect(soil.water[i]).toBeLessThanOrEqual(1 - cement + 1e-9)
        expect(soil.silica[i]).toBeGreaterThanOrEqual(0)
        expect(soil.calcium[i]).toBeGreaterThanOrEqual(0)
        expect(soil.exchange[i]).toBeGreaterThanOrEqual(0)
        expect(Number.isFinite(soil.silica[i] + soil.calcium[i] + soil.exchange[i])).toBe(true)
      }
      expect(sum(soil.roots)).toBeGreaterThan(0)
    }
  })

  it('zero days is a no-op', () => {
    const s0 = createSoilState('loam', SPECIES_ROOTS.rose)
    expect(stepSoil(s0, 'loam', DRY, { root: SPECIES_ROOTS.rose, biomass: 1, growth: 1, activity: 1 }, 0)).toBe(s0)
  })
})
