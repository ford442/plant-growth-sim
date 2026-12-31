/** Sowing and watering by hand: what they do to the bed, and that they replay to the bit. */
import { describe, expect, it } from 'vitest'
import { createClimate, MANUAL_CLIMATE } from '../climate'
import { applyPlantEvent, createPlantSession, journalEvent, replayPlant, stepSession, type PlantEvent, type PlantJournal, type PlantSession } from '../plantSession'
import { SOIL_PROFILES } from '../SoilField'
import { SPECIES_IDS } from '../species'
import { deepFreeze, expectNotMutated } from '../../testing/deepFreeze'
import { grownReach, pour, POUR_MM, POUR_RADIUS, POUR_STEPS, sowProblem } from './gardening'
import { POPULATION_CAP, STEM_SPACING } from './population'
import { cellWidth, GARDEN_RADIUS, GARDEN_WIDTH, layerHeight, porosityField } from './volume'

const DRY = { temperature: 30, humidity: 0.3, light: 0.9, precipitation: 0, wind: 2 }
const GRID = { nx: 32, nz: 32, nk: 16 }
const garden = (climate = MANUAL_CLIMATE): PlantSession => createPlantSession({ species: 'sunflower', soilProfile: 'loam', weather: DRY, climate, ecosystem: true }, GRID)
const run = (s: PlantSession, steps: number) => {
  for (let i = 0; i < steps; i++) s = stepSession(s)
  return s
}
const sowing = (x: number, z: number): PlantEvent => ({ kind: 'sow', species: 'fern', x, z })
const watering = (x: number, z: number, pours = 1): PlantEvent => ({ kind: 'water', x, z, pours })
const water = (s: PlantSession) => s.ecosystem!.fields.water

describe('sowing', () => {
  it('puts a seedling of the species on the spot, with the next id and a log entry', () => {
    const before = run(garden(createClimate({ day: 140 })), 60)
    const after = applyPlantEvent(before, sowing(0.4, 4.2))
    const p = after.plot.at(-1)!
    expect(p).toMatchObject({ id: `p${before.ecosystem!.nextId}`, species: 'fern', x: 0.4, z: 4.2, age: 0 })
    expect(after.plot.slice(0, -1).map((q) => q.id)).toEqual(before.plot.map((q) => q.id))
    expect(after.focusId).toBe(before.focusId)
    expect(after.ecosystem).toMatchObject({ nextId: before.ecosystem!.nextId + 1, births: before.ecosystem!.births + 1 })
    expect(after.ecosystem!.log.at(-1)).toMatchObject({ id: p.id, species: 'fern', what: 'sown' })
    const grown = run(after, 48 * 6).plot.find((q) => q.id === p.id)!
    expect(grown.height).toBeGreaterThan(p.height)
  })

  it('gives every sown plant a seed of its own', () => {
    let s = garden()
    for (const x of [-1, 0, 1, 2]) s = applyPlantEvent(s, sowing(x, 5))
    expect(new Set(s.plot.map((p) => p.seed)).size).toBe(s.plot.length)
  })

  it('refuses a spot outside the bed or too close to a stem, and a full bed, and changes nothing then', () => {
    const s = garden()
    const stem = s.plot[1]
    expect(sowProblem(s.plot, GARDEN_RADIUS + 0.1, 0)).toBe('outside')
    expect(sowProblem(s.plot, stem.x + STEM_SPACING * 0.9, stem.z)).toBe('close')
    expect(sowProblem(Array.from({ length: POPULATION_CAP }, () => ({ x: 9, z: 9 })), 0, 0)).toBe('full')
    for (const [x, z] of [[GARDEN_RADIUS + 0.1, 0], [stem.x, stem.z], [NaN, 0]]) expect(applyPlantEvent(s, sowing(x, z))).toBe(s)
    const apart = applyPlantEvent(s, { kind: 'ecosystem', on: false })
    expect(applyPlantEvent(apart, sowing(0, 5))).toBe(apart)
  })

  it('knows how far each species reaches, in metres that fit a garden', () => {
    for (const species of SPECIES_IDS) {
      const { roots, crown } = grownReach(species)
      expect(roots, species).toBeGreaterThan(0.05)
      expect(crown, species).toBeGreaterThan(0.05)
      expect(Math.max(roots, crown), species).toBeLessThan(GARDEN_RADIUS * 2)
    }
  })
})

describe('watering', () => {
  const dry = run(garden(), 48 * 8)
  const { grid, seed } = dry.ecosystem!
  const pore = porosityField(grid, 'loam', seed)
  /** Litres in the whole volume (the field is a share of the soil's usual pore space). */
  const litres = (field: Float32Array) => field.reduce((a, b) => a + b, 0) * SOIL_PROFILES.loam.porosity * cellWidth(grid) * (GARDEN_WIDTH / grid.nz) * layerHeight(grid) * 1000

  it('adds the pour to the top of the patch, never past the pores, and to nothing else', () => {
    const { fields } = dry.ecosystem!
    const wet = pour(grid, 'loam', seed, fields, 1, 1, 1)
    expect(wet.solute).toBe(fields.solute)
    let touched = 0
    wet.water.forEach((v, i) => {
      expect(v).toBeLessThanOrEqual(pore[i])
      if (v === fields.water[i]) return
      touched++
      expect(v).toBeGreaterThan(fields.water[i])
    })
    expect(touched).toBeGreaterThan(0)
    // what the can held, give or take how the patch falls on the cells
    const poured = litres(wet.water) - litres(fields.water)
    const expected = Math.PI * POUR_RADIUS ** 2 * POUR_MM
    expect(poured).toBeGreaterThan(expected * 0.8)
    expect(poured).toBeLessThan(expected * 1.2)
  })

  it('pours n times at once exactly as n times in a row, and stops when the ground is full', () => {
    const { fields } = dry.ecosystem!
    let one = fields
    for (let i = 0; i < 7; i++) one = pour(grid, 'loam', seed, one, -2, 0.5, 1)
    expect(pour(grid, 'loam', seed, fields, -2, 0.5, 7).water).toEqual(one.water)
    const full = pour(grid, 'loam', seed, fields, -2, 0.5, 1000)
    expect(pour(grid, 'loam', seed, full, -2, 0.5, 1)).toBe(full)
  })

  it('sinks from there: the wetting front goes down with the days', () => {
    const spot = { x: 0, z: 0 }
    const [wet, control] = [run(applyPlantEvent(dry, watering(spot.x, spot.z, 12)), 48 * 2), run(dry, 48 * 2)]
    const column = (s: PlantSession, k: number) => water(s)[(k * grid.nz + grid.nz / 2) * grid.nx + grid.nx / 2]
    const now = applyPlantEvent(dry, watering(spot.x, spot.z, 12))
    const deep = Array.from({ length: grid.nk }, (_, k) => k).filter((k) => column(now, k) === column(dry, k))[0]
    expect(column(wet, deep)).toBeGreaterThan(column(control, deep) + 1e-4)
  })

  it('leaves its input alone, and as a mirror leaves the soil alone', () => {
    const frozen = deepFreeze(structuredClone(dry))
    const after = applyPlantEvent(frozen, watering(0, 0))
    expectNotMutated(frozen)
    expect(water(after)).not.toBe(water(frozen))
    // the page's copy of the soil lags behind the worker's
    const mirrored = applyPlantEvent(dry, watering(0, 0), true)
    expect(mirrored).not.toBe(dry)
    expect(mirrored.ecosystem!.fields).toBe(dry.ecosystem!.fields)
  })
})

describe('the journal of a garden made by hand', () => {
  it('replays bit for bit', () => {
    const climate = createClimate({ day: 140 })
    const origin = { species: 'sunflower' as const, soilProfile: 'loam' as const, weather: DRY, climate, ecosystem: true }
    let live: PlantSession = createPlantSession(origin)
    let journal: PlantJournal = { origin, events: [] }
    const input = (ev: PlantEvent) => {
      journal = journalEvent(journal, ev, live.steps)
      live = applyPlantEvent(live, ev)
    }
    live = run(live, 11)
    input(sowing(0.3, 4.4))
    input({ kind: 'sow', species: 'oak', x: -4.5, z: 0.21 })
    for (let i = 0; i < 5; i++) {
      input(watering(0.3, 4.4))
      live = run(live, POUR_STEPS)
    }
    input({ kind: 'remove', id: 'p1' })
    live = run(live, 9)
    input(watering(-4.5, 0.21, 3))
    live = run(live, 40)
    expect(live.plot.map((p) => p.id)).toEqual(['p0', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'])
    expect(replayPlant(journal, live.steps)).toEqual(live)
  })

  it('merges pours on one spot at one step, and no others', () => {
    const origin = { species: 'sunflower' as const, soilProfile: 'loam' as const, weather: DRY, ecosystem: true }
    let journal: PlantJournal = { origin, events: [] }
    const add = (ev: PlantEvent, step: number) => (journal = journalEvent(journal, ev, step))
    for (let i = 0; i < 60; i++) add(watering(1, 1), 5)
    expect(journal.events).toEqual([{ kind: 'water', x: 1, z: 1, pours: 60, step: 5 }])
    add(watering(1, 1.01), 5)
    add(watering(1, 1.01), 11)
    expect(journal.events.map((e) => e.step)).toEqual([5, 5, 11])
  })
})
