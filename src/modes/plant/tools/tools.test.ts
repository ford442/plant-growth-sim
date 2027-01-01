/** The pure half of the garden tools: what a press means, what a held can owes, what a ray meets, where there is room. */
import { describe, expect, it } from 'vitest'
import { shortcutFor } from '../../../a11y/shortcuts'
import { POUR_STEPS, sowProblem } from '../../../simulation/ecosystem/gardening'
import { MAX_ITERATIONS } from '../../../simulation/LSystemMorph'
import { createPlot } from '../../../simulation/plot'
import { SPECIES_IDS } from '../../../simulation/species'
import { getMorphedPlant } from '../drawing/MorphedPlant'
import { TOOL_IDS } from '../../../stores/toolStore'
import { toolKey } from './act'
import { pourOn, type Can } from './can'
import { Gesture } from './gesture'
import { groundUnder, pickPlant, type Standing, type Vec3 } from './pick'
import { footOf, roomBeside, toCentimetre } from './spots'

describe('a press', () => {
  it('is a click if it stays put, by mouse or by thumb', () => {
    const g = new Gesture()
    expect(g.start(1, 100, 100, false)).toBe(true)
    expect(g.move(1, 102, 101)).toBe('still')
    expect(g.end(1, 102, 101)).toBe('still')
    g.start(2, 100, 100, true)
    expect(g.end(2, 108, 104)).toBe('still')
    expect(g.state).toBeNull()
  })

  it('is a drag once it has strayed, even if it comes back', () => {
    const g = new Gesture()
    g.start(1, 100, 100, false)
    expect(g.move(1, 120, 100)).toBe('drag')
    expect(g.move(1, 100, 100)).toBe('drag')
    expect(g.hold()).toBe(false)
    expect(g.end(1, 100, 100)).toBe('drag')
    // …or if the only sign of it is where it ended
    g.start(1, 100, 100, false)
    expect(g.end(1, 140, 100)).toBe('drag')
  })

  it('is a drag with two fingers, until both are off', () => {
    const g = new Gesture()
    g.start(1, 100, 100, true)
    expect(g.start(2, 200, 100, true)).toBe(false)
    expect(g.end(1, 100, 100)).toBe('drag')
    // the finger left behind begins nothing, and neither does one that joins it
    expect(g.start(3, 100, 100, true)).toBe(false)
    expect(g.end(3, 100, 100)).toBeNull()
    expect(g.end(2, 200, 100)).toBeNull()
    expect(g.start(4, 100, 100, true)).toBe(true)
  })

  it('that is held may move without becoming a drag', () => {
    const g = new Gesture()
    g.start(1, 100, 100, true)
    expect(g.hold()).toBe(true)
    expect(g.move(1, 300, 100)).toBe('held')
    expect(g.end(1, 300, 100)).toBe('held')
    g.start(1, 0, 0, true)
    g.cancel(1)
    expect(g.state).toBeNull()
    expect(g.start(2, 0, 0, true)).toBe(true)
  })
})

describe('a held can', () => {
  /** Pours made by step 600 when the steps come in lumps of `lump`. */
  const poured = (lump: number) => {
    let can: Can = { stroke: 1, poured: 0 }
    let total = 0
    for (let step = 0; step <= 600; step += lump) {
      const next = pourOn(can, step)
      can = next.can
      total += next.pours
    }
    return total
  }

  it('pours by the simulation’s steps, however they fall into frames', () => {
    for (const lump of [1, 2, 5, 24, 100]) expect(poured(lump), `${lump} steps a frame`).toBe(600 / POUR_STEPS)
  })

  it('pours nothing while the clock stands, and starts afresh after an undo', () => {
    const can = { stroke: 1, poured: 40 }
    expect(pourOn(can, 40)).toEqual({ can, pours: 0 })
    expect(pourOn(can, 10)).toEqual({ can: { stroke: 1, poured: 10 }, pours: 0 })
  })
})

describe('picking a plant', () => {
  const stand = (id: string, x: number, z: number, over: Partial<Standing> = {}): Standing => {
    const plant = getMorphedPlant('oak', 4, 11)
    plant.setMorph(1)
    return { id, x, z, yaw: 0, scale: 2 / plant.top, leafy: false, plant, ...over }
  }
  /** Unit direction from `a` to `b`. */
  const towards = (a: Vec3, b: Vec3): Vec3 => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const l = Math.hypot(...d)
    return [d[0] / l, d[1] / l, d[2] / l]
  }
  const EYE: Vec3 = [0, 3, 12]

  it('hits the middle of any branch or leaf, whatever the plant’s turn, place and size', () => {
    for (const species of SPECIES_IDS) {
      for (const [yaw, x, z, tall] of [[0, 0, 0, 1], [1.1, -3, 2, 0.4], [4, 2.5, -4, 3]]) {
        const plant = getMorphedPlant(species, Math.min(4, MAX_ITERATIONS), 23)
        plant.setMorph(0.6)
        const s: Standing = { id: 'a', x, z, yaw, scale: tall / plant.top, leafy: false, plant }
        const p = plant.segmentPose
        const n = plant.clusters.segmentStart[plant.clusters.count]
        for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 40))) {
          const [mx, my, mz] = [0, 1, 2].map((a) => ((p[i * 6 + a] + p[i * 6 + 3 + a]) / 2) * s.scale)
          const at: Vec3 = [x + Math.cos(yaw) * mx + Math.sin(yaw) * mz, my, z - Math.sin(yaw) * mx + Math.cos(yaw) * mz]
          expect(pickPlant(EYE, towards(EYE, at), [s], 1e-4), `${species} segment ${i}`).toBe('a')
        }
      }
    }
  })

  it('misses beside it, takes the nearer of two, and forgives a few pixels', () => {
    const [near, far] = [stand('near', 0, 3), stand('far', 0, -3)]
    const base: Vec3 = [0, 0.1, 3]
    expect(pickPlant(EYE, towards(EYE, base), [far, near], 1e-3)).toBe('near')
    expect(pickPlant(EYE, towards(EYE, [0, 0.1, -3]), [near, far], 1e-3)).not.toBeNull()
    expect(pickPlant(EYE, towards(EYE, [6, 0.1, 3]), [near, far], 1e-3)).toBeNull()
    // behind the eye
    expect(pickPlant(EYE, towards(base, EYE), [near, far], 1e-3)).toBeNull()
    const aside: Vec3 = [0.12, 0.05, 3]
    expect(pickPlant(EYE, towards(EYE, aside), [near], 1e-4)).toBeNull()
    expect(pickPlant(EYE, towards(EYE, aside), [near], 0.02)).toBe('near')
  })
})

describe('picking in a bed', () => {
  it('only ever names a plant the ray really meets', () => {
    // one plant that fills the view, and five more behind and beside it at scales that do not divide evenly
    const places = [[0, 1.2, 2.753959558892947], [-3.2, -1.6, 0.11600340360586785], [2.6, 1, 0.267137347100434], [-2.4, 1.6, 0.29181673802862124], [3.4, -1.8, 0.08700255424092125], [0.2, -2.2, 0.2719477073916152]]
    const plant = getMorphedPlant('sunflower', 2, 1000)
    plant.setMorph(0)
    const bed = places.map(([x, z, scale], i): Standing => ({ id: `p${i}`, x, z, yaw: i, scale, leafy: true, plant }))
    const eye: Vec3 = [0, 7.5, 13]
    let hits = 0
    for (let i = -30; i <= 30; i++) {
      for (let j = 0; j <= 60; j++) {
        const to = [i * 0.02, j * 0.02 - 7.5, 1.2 - 13]
        const l = Math.hypot(...to)
        const d: Vec3 = [to[0] / l, to[1] / l, to[2] / l]
        const found = pickPlant(eye, d, bed, 4e-3)
        if (found === null) continue
        hits++
        expect(pickPlant(eye, d, bed.filter((s) => s.id === found), 4e-3), `ray ${i}, ${j} names ${found}`).toBe(found)
      }
    }
    expect(hits).toBeGreaterThan(100)
  })
})

describe('the ground', () => {
  it('is where a ray from above comes down', () => {
    expect(groundUnder([0, 5, 5], [0, -Math.SQRT1_2, -Math.SQRT1_2])!.z).toBeCloseTo(0)
    expect(groundUnder([0, 5, 5], [0, 0, -1])).toBeNull()
    expect(groundUnder([0, 5, 5], [0, 1, 0])).toBeNull()
    expect(groundUnder([0, -1, 5], [0, -1, 0])).toBeNull()
  })

  it('at a plant’s foot stands for the plant', () => {
    const plot = createPlot('oak', 'loam')
    expect(footOf(plot, { x: plot[2].x + 0.2, z: plot[2].z })).toBe(plot[2].id)
    expect(footOf(plot, { x: plot[2].x + 1.2, z: plot[2].z })).toBeNull()
  })

  it('has room beside a plant until it is full', () => {
    let plot: { id: string; x: number; z: number }[] = createPlot('oak', 'loam')
    const [x, z] = [plot[0].x, plot[0].z]
    let n = 0
    for (let spot = roomBeside(plot, { x, z }); spot; spot = roomBeside(plot, { x, z })) {
      expect(sowProblem(plot, spot.x, spot.z)).toBeNull()
      expect(spot).toEqual(toCentimetre(spot))
      plot = [...plot, { id: `n${n++}`, ...spot }]
    }
    expect(n).toBeGreaterThan(3)
  })
})

describe('the keys', () => {
  it('take up each tool, and none is the shell’s', () => {
    const keys = ['l', 'p', 'w', 'f', 'u', 'Escape']
    expect(keys.map(toolKey)).toEqual(['look', 'plant', 'water', 'fell', 'undo', 'look'])
    expect(keys.slice(0, 4).map(toolKey)).toEqual([...TOOL_IDS])
    expect(toolKey('P')).toBe('plant')
    for (const key of [' ', '1', '?', '[', 'constructor', 'a']) expect(toolKey(key)).toBeNull()
    for (const key of keys) expect(shortcutFor({ key, modified: false, target: 'other' })).toBeNull()
  })
})
