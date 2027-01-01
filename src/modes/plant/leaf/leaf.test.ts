import { describe, expect, it } from 'vitest'
import { leafStatus } from '../../../explain/leaf'
import { createClimate } from '../../../simulation/climate'
import { SPECIES_PHYSIOLOGY, transpiration } from '../../../simulation/physiology'
import type { SpeciesId } from '../../../simulation/species'
import { useSimStore, type SimState } from '../../../stores/simStore'
import { AIR_BELOW, LEAF_ANATOMY, leafPatch, leafSection, PATCH_RADIUS, poreWidth, SECTION_WIDTH } from './anatomy'
import { carbonDot, CARBON_DOTS, waterDot, WATER_DOTS, WATER_SLOTS, type Dot } from './gasFlow'
import { leafReading } from './reading'
import { easeReading } from './shown'
import { createStomaShape, ROWS, shapeStoma } from './stomaShape'

const SPECIES = Object.keys(LEAF_ANATOMY) as SpeciesId[]

describe('the leaf section', () => {
  it.each(SPECIES)('of a %s is the same every time, inside its frame and its blade', (id) => {
    const leaf = leafSection(id)
    expect(leafSection(id)).toEqual(leaf)
    for (const c of leaf.cells) {
      expect(c.w, c.kind).toBeGreaterThan(0)
      expect(Math.abs(c.x) + c.w / 2).toBeLessThanOrEqual(SECTION_WIDTH / 2 + 0.01)
      expect(c.y - c.h / 2).toBeGreaterThan(-0.01)
      expect(c.y + c.h / 2).toBeLessThan(leaf.thickness + 0.01)
    }
    expect(leaf.cells.filter((c) => c.round).length).toBeLessThan(700) // two instances each, 1400 drawn
    expect(leaf.cells.filter((c) => !c.round).length).toBeLessThan(259)
    expect(leaf.plastids.length).toBeLessThan(1400)
  })

  it.each(SPECIES)('of a %s has a pore, a gap in the skin and air over it', (id) => {
    const leaf = leafSection(id)
    expect(leaf.stomata.length).toBeGreaterThanOrEqual(2)
    for (const x of leaf.stomata) {
      const over = leaf.cells.filter((c) => Math.abs(c.x - x) < c.w / 2 && c.y - c.h / 2 < leaf.skin + 8)
      expect(over).toEqual([])
    }
  })

  it('has palisade cells in leaves of the sun and none in a fern or a grass', () => {
    const palisade = (id: SpeciesId) => leafSection(id).cells.filter((c) => c.kind === 'palisade').length
    expect(palisade('sunflower')).toBeGreaterThan(palisade('rose'))
    expect(palisade('fern') + palisade('bamboo')).toBe(0)
  })
})

describe('the patch of underside', () => {
  it.each(SPECIES)('of a %s holds the stomata its density gives, apart and whole', (id) => {
    const patch = leafPatch(id)
    const { stomaDensity, stomaLength } = LEAF_ANATOMY[id]
    expect(patch.length).toBe(Math.max(1, Math.round(stomaDensity * Math.PI * (PATCH_RADIUS / 1000) ** 2)))
    expect(patch.length).toBeLessThanOrEqual(8)
    patch.forEach((s, i) => {
      expect(Math.hypot(s.x, s.y) + stomaLength / 2).toBeLessThan(PATCH_RADIUS)
      for (const o of patch.slice(i + 1)) expect(Math.hypot(s.x - o.x, s.y - o.y)).toBeGreaterThan(stomaLength * 0.75)
    })
  })
})

describe('a stoma', () => {
  /** Area of a strip, from its rows. */
  const area = (strip: Float32Array, from = 0) => {
    let sum = 0
    for (let j = from; j < from + ROWS; j++) {
      const [a, b] = [strip[j * 6 + 3] - strip[j * 6], strip[j * 6 + 9] - strip[j * 6 + 6]]
      sum += ((a + b) / 2) * (strip[j * 6 + 7] - strip[j * 6 + 1])
    }
    return sum
  }

  it.each([false, true])('opens a wider pore the further open it is (grass: %s)', (grass) => {
    const shape = createStomaShape()
    const pores = [0, 0.25, 0.5, 1].map((open) => {
      shapeStoma(poreWidth(open, { stomaLength: 1, grass }), grass, shape)
      for (const part of [shape.guard, shape.lumen, shape.pore]) expect(part.every(Number.isFinite)).toBe(true)
      // the guard cells never thin to nothing or cross the pore
      expect(area(shape.guard)).toBeGreaterThan(0.05)
      expect(area(shape.lumen)).toBeGreaterThan(0.02)
      return area(shape.pore)
    })
    expect(pores[0]).toBe(0)
    expect(pores[1]).toBeGreaterThan(0)
    expect(pores[2]).toBeCloseTo(2 * pores[1])
    expect(pores[3]).toBeCloseTo(2 * pores[2])
  })
})

describe('the gases in the section', () => {
  const leaf = leafSection('sunflower')
  const dot: Dot = { x: 0, y: 0, fade: 0, vapour: false }
  /** Dots leaving the leaf per second at this flux, counted over a minute. */
  const escapes = (flux: number) => {
    let n = 0
    for (let i = 0; i < WATER_SLOTS; i++) {
      let before = NaN
      for (let t = 0; t < 60; t += 0.05) {
        if (!waterDot(leaf, i, t, flux, dot)) break
        if (before > 0 && dot.y <= 0) n++
        before = dot.y
      }
    }
    return n / 60
  }

  it('leave at a rate that is the transpiration', () => {
    expect(escapes(0)).toBe(0)
    expect(escapes(0.8) / escapes(0.4)).toBeCloseTo(2, 1)
    expect(escapes(0.4)).toBeCloseTo((0.4 * WATER_DOTS) / 6, 0)
  })

  it('stay in the picture, and only pass the skin through a pore', () => {
    for (const [slots, at] of [[WATER_SLOTS, waterDot], [CARBON_DOTS, carbonDot]] as const) {
      for (let i = 0; i < slots; i++) {
        for (let t = 0; t < 6; t += 0.1) {
          if (!at(leaf, i, t, 1.4, dot)) continue
          expect(dot.y).toBeGreaterThan(-AIR_BELOW)
          expect(dot.y).toBeLessThan(leaf.thickness)
          expect(dot.fade).toBeGreaterThanOrEqual(0)
          expect(dot.fade).toBeLessThanOrEqual(1)
          if (dot.y > 0 && dot.y < leaf.skin * 0.6) expect(Math.min(...leaf.stomata.map((x) => Math.abs(x - dot.x)))).toBeLessThan(6)
        }
      }
    }
  })

  it('stand still when no time passes', () => {
    waterDot(leaf, 3, 2, 1, dot)
    const first = { ...dot }
    waterDot(leaf, 3, 2, 1, dot)
    expect(dot).toEqual(first)
  })
})

describe('the reading', () => {
  const state = (over: Partial<SimState>): SimState => ({ ...useSimStore.getInitialState(), ...over })
  const bright = { temperature: 24, humidity: 0.7, light: 0.95, wind: 1, precipitation: 0 }

  it('is the simulated stomata, and the flux the soil is asked for', () => {
    const s = state({ weather: bright, stomata: 0.37, waterStatus: 0.9 })
    const leaf = leafReading(s, 1)
    expect(leaf.stomata).toBe(0.37)
    expect(leaf.midday).toBe(false)
    expect(leaf.flux).toBeCloseTo(transpiration(SPECIES_PHYSIOLOGY[s.species], bright, 0.37, 1), 12)
  })

  it('settles on noon when the days go by too fast to follow, and comes back when they slow', () => {
    const night = { ...bright, light: 0 }
    const s = state({ weather: night, stomata: 0.04, waterStatus: 0.95, climate: createClimate({ manual: false, day: 170 }) })
    expect(leafReading(s, 3)).toMatchObject({ midday: true })
    expect(leafReading(s, 3).stomata).toBeGreaterThan(0.4)
    expect(leafReading(s, 0.05)).toMatchObject({ midday: false, stomata: 0.04 })
  })

  it('says why the stomata are not open', () => {
    const say = (over: Partial<SimState>) => {
      const s = state(over)
      return leafStatus(leafReading(s, 1), s.waterStatus, s.soil.supply)
    }
    expect(say({ weather: bright, stomata: 1, waterStatus: 0.95 }).id).toBe('open')
    expect(say({ weather: { ...bright, light: 0 }, stomata: 0.05, waterStatus: 0.95 }).id).toBe('dark')
    const dry = say({ weather: { ...bright, temperature: 33, humidity: 0.1 }, stomata: 0.25, waterStatus: 0.95 })
    expect(dry.id).toBe('held')
    expect(dry.text).toMatch(/air/)
    expect(dry.text).toMatch(/costs \d+%/)
  })

  it('eases to a new reading, and jumps there when time stands still', () => {
    const a = leafReading(state({ weather: bright, stomata: 0.2 }), 1)
    const b = leafReading(state({ weather: bright, stomata: 0.8 }), 1)
    const shown = { ...a }
    easeReading(shown, b, 1 / 60)
    expect(shown.stomata).toBeGreaterThan(0.2)
    expect(shown.stomata).toBeLessThan(0.3)
    easeReading(shown, b, 0)
    expect(shown).toEqual(b)
  })

  it('covers every species the physiology has', () => {
    expect(SPECIES.sort()).toEqual(Object.keys(SPECIES_PHYSIOLOGY).sort())
  })
})
