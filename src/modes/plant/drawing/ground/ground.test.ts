import { describe, expect, it } from 'vitest'
import { SOIL_PROFILE_IDS } from '../../../../simulation/SoilField'
import { RELIEF, SOIL_LOOK, WET_SOIL, soilAt, soilWetness } from '../soilLook'
import { COARSE_STEP, FADE, STEP, buildSheet, clearance, greenery, groundHeight, type Plot } from './groundShape'
import { paintSoil } from './soilTexture'
import { patches, scatter, sproutShare } from './tufts'

const PLANTS = [{ x: 0, z: 0 }, { x: 2.5, z: -1 }]
const HERE = { x: 0, z: 0 }
const DISK: Plot = { minX: -FADE[1], maxX: FADE[1], minZ: -FADE[1], maxZ: FADE[1], fades: true }
const BLOCK: Plot = { minX: -6.4, maxX: 6.4, minZ: -6.4, maxZ: 1.2, fades: false }

describe('the surface', () => {
  it('dips under 0 and never rises over it, and is level round a stem', () => {
    for (let i = 0; i < 2000; i++) {
      const [x, z] = [(i % 50) * 0.37 - 9, Math.floor(i / 50) * 0.41 - 8]
      const y = groundHeight(x, z, clearance(x, z, PLANTS))
      expect(y).toBeLessThanOrEqual(0)
      expect(y).toBeGreaterThanOrEqual(-RELIEF)
    }
    expect(groundHeight(0.05, 0, clearance(0.05, 0, PLANTS))).toBe(-0)
  })

  it.each([STEP, COARSE_STEP])('fades to nothing at the edge, and is whole where the plants stand (%s m)', (step) => {
    const { positions, colors, indices } = buildSheet(DISK, HERE, PLANTS, 0.7, step)
    for (let v = 0; v * 3 < positions.length; v++) {
      const r = Math.hypot(positions[v * 3], positions[v * 3 + 2])
      if (r <= FADE[0]) expect(colors[v * 4 + 3]).toBe(1)
      if (r >= FADE[1]) expect(colors[v * 4 + 3]).toBe(0)
    }
    expect(Math.max(...indices)).toBeLessThan(positions.length / 3)
  })

  it('faces up, and a block’s rim outward, all the way round', () => {
    for (const plot of [DISK, BLOCK]) {
      const { positions: p, normals: n, indices } = buildSheet(plot, HERE, PLANTS, 0.7)
      for (let t = 0; t < indices.length; t += 3) {
        const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3]
        const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]]
        const v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]
        const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
        expect(face[0] * n[a] + face[1] * n[a + 1] + face[2] * n[a + 2]).toBeGreaterThan(0)
      }
    }
    const { positions } = buildSheet(BLOCK, HERE, PLANTS, 0.7)
    const low = Math.min(...Array.from({ length: positions.length / 3 }, (_, v) => positions[v * 3 + 1]))
    expect(low).toBeLessThan(-RELIEF) // it reaches the faces below
  })

  it('belongs to the bed: the close view of a plant shows the patch the wide one does', () => {
    const at = PLANTS[1]
    const wide = scatter('grass', DISK, HERE, PLANTS, 0.7).filter((s) => Math.hypot(s.x - at.x, s.z - at.z) < 3)
    const close = scatter('grass', DISK, at, PLANTS, 0.7)
    for (const s of wide) expect(close.some((c) => Math.abs(c.x + at.x - s.x) < 1e-9 && Math.abs(c.z + at.z - s.z) < 1e-9)).toBe(true)
    expect(wide.length).toBeGreaterThan(5)
  })
})

describe('grass and moss', () => {
  it('keep clear of every plant, and inside the plot', () => {
    for (const kind of ['grass', 'moss'] as const) {
      const sprouts = scatter(kind, BLOCK, HERE, PLANTS, 1)
      expect(sprouts.length).toBeGreaterThan(10)
      for (const s of sprouts) {
        expect(clearance(s.x, s.z, PLANTS)).toBeGreaterThan(0.45)
        expect(s.z).toBeLessThanOrEqual(BLOCK.maxZ)
        expect(s.y).toBeLessThanOrEqual(0)
      }
      expect(scatter(kind, BLOCK, HERE, PLANTS, 1)).toEqual(sprouts) // the same ones every time
    }
    expect(greenery(0.1, 0.1, clearance(0.1, 0.1, PLANTS))).toBe(0)
  })

  it('are cut into patches without losing one', () => {
    const sprouts = scatter('grass', DISK, HERE, PLANTS, 0.7)
    const cut = patches(sprouts)
    expect(cut.flat()).toHaveLength(sprouts.length)
    expect(cut.length).toBeLessThanOrEqual(25) // a draw call each
  })

  it('thin out as they get small, and are not drawn at the lowest tier', () => {
    for (const tier of ['medium', 'high', 'ultra'] as const) {
      const shares = [1, 3, 6, 12, 24, 100].map((px) => sproutShare(tier, px))
      expect(shares).toEqual([...shares].sort((a, b) => a - b))
      expect(shares[0]).toBe(0)
    }
    expect(sproutShare('high', 100)).toBe(1)
    expect(sproutShare('low', 100)).toBe(0)
  })
})

describe('the soil’s look', () => {
  it('is darker the wetter it is', () => {
    const levels = [0, 0.2, 0.4, 0.6, 0.8, 1].map(soilWetness)
    expect(levels).toEqual([...levels].sort((a, b) => a - b))
    expect([levels[0], levels[5]]).toEqual([0, 1])
    expect(WET_SOIL).toBeLessThan(1)
  })

  it('is one picture per profile, the same every time, and tiles', () => {
    const size = 64
    const pictures = SOIL_PROFILE_IDS.map((id) => paintSoil(id, size))
    expect(paintSoil('loam', size)).toEqual(pictures[SOIL_PROFILE_IDS.indexOf('loam')])
    const means = pictures.map(({ color }) => [0, 1, 2].map((k) => color.filter((_, i) => i % 4 === k).reduce((a, b) => a + b, 0) / (size * size)).join())
    expect(new Set(means).size).toBe(SOIL_PROFILE_IDS.length)
    for (const { color, normal } of pictures) {
      // the step over the seam is no bigger than the steps inside
      const step = (x: number, x1: number) => {
        let sum = 0
        for (let y = 0; y < size; y++) sum += Math.abs(color[(y * size + x) * 4] - color[(y * size + x1) * 4])
        return sum / size
      }
      const inside = Array.from({ length: size - 1 }, (_, x) => step(x, x + 1))
      expect(step(size - 1, 0)).toBeLessThanOrEqual(Math.max(...inside))
      for (let i = 2; i < normal.length; i += 4) expect(normal[i]).toBeGreaterThan(127) // nothing faces down
    }
  })

  it('turns into the parent rock with depth', () => {
    for (const id of SOIL_PROFILE_IDS) expect(soilAt(id, 3)).toBe(SOIL_LOOK[id].rock)
  })
})
