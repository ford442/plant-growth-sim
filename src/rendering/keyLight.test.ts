import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { KEY_LIGHT_POSITION, fitShadowRect, type ShadowRect } from './keyLight'

const rect = (): ShadowRect => ({ left: 0, right: 0, top: 0, bottom: 0 })
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** The shadow camera three builds for a directional light at the key light's place, with this frustum. */
function shadowCamera(r: ShadowRect): THREE.OrthographicCamera {
  const c = new THREE.OrthographicCamera(r.left, r.right, r.top, r.bottom, 1, 40)
  c.position.set(...KEY_LIGHT_POSITION)
  c.lookAt(0, 0, 0)
  c.updateMatrixWorld()
  return c
}

describe('fitShadowRect', () => {
  const boxes: [string, THREE.Vector3, THREE.Vector3][] = [
    ['a seedling', v(-0.03, 0, -0.03), v(0.03, 0.15, 0.03)],
    ['a tall oak off centre', v(-4.2, 0, -2.6), v(-2.2, 4.2, -0.6)],
    ['the whole bed', v(-4.2, -0.1, -3), v(4.2, 4.2, 2.4)],
  ]

  for (const [name, min, max] of boxes) {
    it(`holds ${name} and its shadow on the ground, and little else`, () => {
      const r = fitShadowRect(min, max, rect())
      const camera = shadowCamera(r)
      const [lx, ly, lz] = KEY_LIGHT_POSITION
      let reach = 0
      for (const x of [min.x, max.x]) {
        for (const y of [min.y, max.y]) {
          for (const z of [min.z, max.z]) {
            const p = v(x, y, z)
            const ground = p.clone().addScaledVector(v(lx, ly, lz), -y / ly)
            for (const q of [p, ground]) {
              const ndc = q.project(camera)
              expect(Math.abs(ndc.x)).toBeLessThanOrEqual(1)
              expect(Math.abs(ndc.y)).toBeLessThanOrEqual(1)
              reach = Math.max(reach, Math.abs(ndc.x), Math.abs(ndc.y))
            }
          }
        }
      }
      expect(reach).toBeGreaterThan(0.5) // the map is spent on the plants
    })
  }

  it('moves in steps, so slow growth does not shift the frustum every frame', () => {
    const seen = new Set<string>()
    for (let h = 1; h < 1.1; h += 0.001) seen.add(JSON.stringify(fitShadowRect(v(-0.3, 0, -0.3), v(0.3, h, 0.3), rect())))
    expect(seen.size).toBeLessThanOrEqual(3)
  })
})

describe('a light that moves', () => {
  const [min, max] = [v(-1, 0, -1), v(1, 2, 1)]

  it('is the fixed key light by default', () => {
    expect(fitShadowRect(min, max, rect(), KEY_LIGHT_POSITION)).toEqual(fitShadowRect(min, max, rect()))
  })

  it('holds the box from any side, low or high', () => {
    for (const light of [[0.97, 0.25, 0], [-0.6, 0.5, 0.62], [0, 0.96, 0.28]] as [number, number, number][]) {
      const r = fitShadowRect(min, max, rect(), light)
      const c = new THREE.OrthographicCamera(r.left, r.right, r.top, r.bottom, -50, 50)
      c.position.set(...light)
      c.lookAt(0, 0, 0)
      c.updateMatrixWorld()
      for (const x of [min.x, max.x]) {
        for (const y of [min.y, max.y]) {
          for (const z of [min.z, max.z]) {
            const p = v(x, y, z).project(c)
            expect(Math.abs(p.x)).toBeLessThanOrEqual(1)
            expect(Math.abs(p.y)).toBeLessThanOrEqual(1)
          }
        }
      }
    }
  })
})
