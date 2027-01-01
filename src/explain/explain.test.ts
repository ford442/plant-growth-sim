/** The sentence picked for representative states. */
import { describe, expect, it } from 'vitest'
import { createCrystalState, stepCrystal } from '../simulation/CrystalGrowth'
import { GEMSTONE_PRESETS, type GeologyState } from '../simulation/GemstonePresets'
import { createLytic } from '../simulation/parasite/lytic/sandbox'
import { createWorld, DEFAULT_CONFIG, stepWorld } from '../simulation/parasite/world'
import { FIXED_STEP_CLOCKS } from '../simulation/parasite/fixedStep'
import { IN_LEAF } from '../simulation/phenology'
import { SPECIES_PHYSIOLOGY } from '../simulation/physiology'
import { explainGem } from './gem'
import { explainLytic, explainParasite } from './parasite'
import { explainPlant, type PlantExplainState } from './plant'

const weather = { temperature: 24, humidity: 0.7, light: 0.9, wind: 1 }
const plant: PlantExplainState = { species: 'sunflower', physiology: SPECIES_PHYSIOLOGY.sunflower, waterStatus: 1, nutrientStatus: 1, soil: { supply: 1 } }

describe('explainPlant', () => {
  const first = (s: Partial<PlantExplainState>, w: Partial<typeof weather> = {}) =>
    explainPlant({ ...plant, ...s }, { ...weather, ...w })

  it('says when nothing holds growth back', () => {
    expect(first({})).toEqual(['Nothing is holding growth back: the sunflower is at 100% of its best rate.'])
  })

  it('names drought by what the roots supply', () => {
    expect(first({ waterStatus: 0.5, soil: { supply: 0.34 } })).toEqual([
      'Growth is limited by drought: roots supply 34% of what the leaves transpire.',
      expect.stringMatching(/^Its stomata have closed to \d+% to save water/),
      'Add rain, or raise the humidity.',
    ])
  })

  it('tells a plant still drinking from one in dry soil', () => {
    expect(first({ waterStatus: 0.6 })[0]).toContain('only 60% rehydrated')
  })

  it('says how far the stomata are open, and which of air, soil and stem shut them', () => {
    const dry = first({}, { humidity: 0.1, light: 1, wind: 5 })
    expect(dry[0]).toMatch(/^Stomata are \d+% open: the air is dry and the leaves lose water faster than the stem can bring it, so growth is limited by water, not light\.$/)
    expect(dry[1]).toContain('more rain will not help')
    const both = first({ waterStatus: 0.85, soil: { supply: 0.8 } }, { humidity: 0.1, light: 1 })
    expect(both[0]).toMatch(/^Stomata are \d+% open: the air is dry and the soil cannot keep up, so growth is limited by water, not light\.$/)
    expect(both[1]).toBe('Add rain, or raise the humidity.')
  })

  it.each([
    [{ temperature: 4 }, 'too cold'],
    [{ temperature: 12 }, 'limited by cold'],
    [{ temperature: 31 }, 'limited by heat'],
    [{ temperature: 39 }, 'too hot'],
    [{ light: 0.2 }, 'limited by darkness'],
    [{ wind: 15 }, 'limited by wind'],
  ])('%o reads “%s”', (w, words) => {
    expect(first({}, w)[0]).toContain(words)
  })

  it('names calcium, and a second factor when there is one', () => {
    expect(first({ nutrientStatus: 0.5 })[0]).toContain('limited by calcium: the plant has 50%')
    expect(first({ nutrientStatus: 0.5 }, { wind: 15 })).toHaveLength(3)
    expect(first({ nutrientStatus: 0.5 }, { wind: 15 })[1]).toBe('Wind is holding it back too (65% of best).')
  })

  it('blames the neighbours, not the slider, for shade', () => {
    const lines = first({ share: 0.3 })
    expect(lines).toHaveLength(2)
    expect(lines[1]).toContain('only 30% of the light')
  })

  it('sends a visitor to manual weather when a climate is in charge', () => {
    expect(first({ seasons: true }, { temperature: 4 }).at(-1)).toBe('Switch on manual weather to change that yourself.')
  })

  it('knows dormancy and death', () => {
    expect(first({ species: 'oak', phenology: { ...IN_LEAF, stage: 'dormant' } })[0]).toContain('dormant')
    expect(first({ phenology: { ...IN_LEAF, stage: 'dead' } })).toHaveLength(1)
  })
})

describe('explainGem', () => {
  const def = GEMSTONE_PRESETS.emerald
  const after = (partial: Partial<GeologyState>, days = 2) => {
    const env = { ...def.defaults, ...partial }
    let crystal = createCrystalState('emerald', env)
    for (let t = 0; t < days; t += 0.25) crystal = stepCrystal(crystal, 'emerald', env, 0.25)
    return explainGem(def, crystal, env)
  }

  it('reads slow growth as a clear stone and fast growth as a clouded one', () => {
    expect(after({ saturation: 1.12 })[0]).toContain('Slow growth (S 1.12)')
    expect(after({ saturation: 1.12 })[1]).toBe('Grown this way it stays clear.')
    const fast = after({ saturation: 2.2 })
    expect(fast[0]).toContain('Fast growth (S 2.20)')
    expect(fast[1]).toContain('cloud of inclusions')
  })

  it('says why nothing grows', () => {
    expect(after({ saturation: 0.8 })[0]).toContain('undersaturated (S 0.80)')
    expect(after({ temperature: 1300, pressure: 0.01 })[0]).toMatch(/not stable|resorbed|dissolving/)
  })
})

describe('explainParasite', () => {
  it('opens with a naive immune system, where the parasites are and the last event', () => {
    const lines = explainParasite(createWorld())
    expect(lines).toHaveLength(3)
    expect(lines[0]).toContain('not mounted a response')
    expect(lines[1]).toContain('outside cells')
    expect(lines[2]).toMatch(/^Latest: .*sporozoites/)
  })

  it('reads the immune fields', () => {
    const world = createWorld()
    const fighting = { ...world, host: { ...world.host, fields: { ...world.host.fields, ifnGamma: 0.6, irg: 0.5 } } }
    expect(explainParasite(fighting)[0]).toContain('IFN-γ 60%, IRG 50%')
    const collapsed = { ...world, host: { ...world.host, collapsed: true } }
    expect(explainParasite(collapsed)[0]).toContain('collapsed')
    const suppressed = stepWorld(createWorld({ ...DEFAULT_CONFIG, immunosuppression: 1 }), { ...DEFAULT_CONFIG, immunosuppression: 1 }, FIXED_STEP_CLOCKS)
    expect(explainParasite(suppressed)[0]).toContain('100% suppressed')
    expect(explainParasite({ ...world, host: { ...world.host, health: 0 } })[0]).toContain('host has died')
  })

  it('has one line for the lytic sandbox: its phase', () => {
    expect(explainLytic(createLytic(1))).toEqual([expect.stringMatching(/^Glide: /)])
  })
})
