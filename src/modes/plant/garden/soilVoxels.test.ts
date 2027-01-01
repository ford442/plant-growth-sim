import { describe, expect, it } from 'vitest'
import { GARDEN_GRID } from '../../../simulation/ecosystem/soilKernel'
import { exposedCells, GARDEN_OVERLAY_IDS, maxExposed, overlayRamp, writeSoilColor } from './soilVoxels'

describe('the soil block', () => {
  const grid = { nx: 8, nz: 6, nk: 4 }
  const at = (i: number) => ({ x: i % 8, z: Math.floor(i / 8) % 6, k: Math.floor(i / 48) })

  it('draws each cell that shows, once', () => {
    const cells = [...exposedCells(grid, 6)]
    expect(new Set(cells).size).toBe(cells.length)
    // the whole top, and a ring of 2 × (8 + 6) − 4 cells in each layer below
    expect(cells.length).toBe(48 + 3 * 24)
    expect(cells.length).toBeLessThanOrEqual(maxExposed(grid))
  })

  it('shows the section where it is cut', () => {
    const cells = [...exposedCells(grid, 3)].map(at)
    expect(Math.max(...cells.map((c) => c.z))).toBe(2)
    expect(cells.filter((c) => c.z === 2)).toHaveLength(8 * 4) // the cut face, all of it
    expect([...exposedCells(grid, 0)].map(at).every((c) => c.z === 0)).toBe(true) // never cut to nothing
  })

  it('leaves the top to the ground when no overlay is picked, but not the faces', () => {
    const faces = [...exposedCells(grid, 3, false)]
    expect(faces).toEqual([...exposedCells(grid, 3)].filter((i) => at(i).k > 0 || at(i).x % 7 === 0 || at(i).z % 2 === 0))
    expect(faces.map(at).filter((c) => c.z === 2)).toHaveLength(8 * 4)
  })

  it('draws bare soil darker where it is wet, and as rock far down', () => {
    const out = new Float32Array(9)
    writeSoilColor('loam', 0.1, 0.1, 5, out, 0)
    writeSoilColor('loam', 0.1, 0.9, 5, out, 3)
    writeSoilColor('loam', 2.3, 0.1, 5, out, 6)
    for (let k = 0; k < 3; k++) {
      expect(out[3 + k]).toBeLessThan(0.6 * out[k])
      expect(out[6 + k]).toBeGreaterThan(out[k])
    }
  })

  it('is a small part of the volume', () => {
    expect(exposedCells(GARDEN_GRID, 64).length).toBeLessThan(0.1 * 64 * 64 * 32)
  })

  it('has a colour for every byte of every overlay', () => {
    for (const id of GARDEN_OVERLAY_IDS) {
      const ramp = overlayRamp(id)
      expect(ramp).toHaveLength(768)
      expect(ramp.slice(0, 3)).not.toEqual(ramp.slice(-3))
    }
  })
})
