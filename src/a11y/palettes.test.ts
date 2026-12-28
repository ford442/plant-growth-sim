/** The overlay ramps and tissue colours, checked under simulated colour-vision deficiency. */
import { describe, expect, it } from 'vitest'
import { CHART_COLOURS } from '../components/charts/chartMath'
import { HEX, SAFE_HEX } from '../modes/plant/cellular/palette'
import { OVERLAYS, SAFE_STOPS, SOIL_OVERLAY_IDS } from '../modes/plant/soil/palette'
import { rampColor } from '../simulation/color'
import { useDisplayStore } from '../stores/displayStore'
import { difference, labOf, VISIONS } from './cvd'

const samples = (stops: [number, string][]) => [0, 0.25, 0.5, 0.75, 1].map((t) => rampColor(stops, t))

/** Lightness steadily up or steadily down: the ramp still reads with no hue at all. */
function monotone(values: number[]): boolean {
  const steps = values.slice(1).map((v, i) => v - values[i])
  return steps.every((d) => d > 0) || steps.every((d) => d < 0)
}

describe('soil overlay ramps', () => {
  it.each(SOIL_OVERLAY_IDS)('%s: every quarter of the ramp can be told from the next, with any vision', (id) => {
    for (const stops of [OVERLAYS[id].stops, SAFE_STOPS[id]]) {
      const colours = samples(stops)
      for (const vision of VISIONS) {
        for (let i = 1; i < colours.length; i++) expect(difference(colours[i - 1], colours[i], vision), `${vision} ${i}`).toBeGreaterThan(8)
      }
    }
  })

  it.each(SOIL_OVERLAY_IDS)('%s: the colour-safe ramp orders by lightness', (id) => {
    for (const vision of VISIONS) expect(monotone(samples(SAFE_STOPS[id]).map((c) => labOf(c, vision)[0])), vision).toBe(true)
  })
})

describe('tissue colours', () => {
  const LEGEND = ['pith', 'primaryXylem', 'fibreWall', 'cambiumLumen', 'companionLumen', 'cortexLumen', 'epidermisLumen'] as const

  it('keeps the seven legend colours of the safe palette far apart with any vision', () => {
    for (const vision of VISIONS) {
      LEGEND.forEach((a, i) => {
        for (const b of LEGEND.slice(i + 1)) expect(difference(SAFE_HEX[a]!, SAFE_HEX[b]!, vision), `${vision} ${a} ${b}`).toBeGreaterThan(25)
      })
    }
  })

  it('keeps what a leaf section is read by apart with any vision', () => {
    // neighbours in the picture: guard cells in the skin, the two gases, the green layers and the vein between them
    const PAIRS = [['guard', 'leafSkin'], ['guard', 'pore'], ['carbon', 'vapour'], ['carbon', 'palisade'], ['palisade', 'spongy'], ['spongy', 'sheath'], ['spongy', 'leafSkin'], ['guard', 'spongy']] as const
    const safe = { ...HEX, ...SAFE_HEX }
    for (const vision of VISIONS) {
      for (const [a, b] of PAIRS) expect(difference(safe[a], safe[b], vision), `${vision} ${a} ${b}`).toBeGreaterThan(15)
    }
  })

  it('switches the colours in use, and back', () => {
    const before = HEX.fibreWall
    useDisplayStore.getState().setColourSafe(true)
    expect(HEX.fibreWall).toBe(SAFE_HEX.fibreWall)
    useDisplayStore.getState().setColourSafe(false)
    expect(HEX.fibreWall).toBe(before)
  })
})

describe('chart colours', () => {
  it('keeps two runs in one chart apart with any vision, and both off the panel', () => {
    for (const vision of VISIONS) {
      expect(difference(CHART_COLOURS.main, CHART_COLOURS.other, vision), vision).toBeGreaterThan(25)
      for (const c of Object.values(CHART_COLOURS)) expect(difference(c, '#101810', vision), vision).toBeGreaterThan(25)
    }
  })
})
