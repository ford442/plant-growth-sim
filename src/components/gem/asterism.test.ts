import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { NEEDLES, addStar, createStarInputs, orientStar, starLight } from './asterism'

/** Brightness at `tilt` degrees from the c-axis, `azimuth` degrees round it. */
const at = (tilt: number, azimuth: number) => {
  const [t, a] = [(tilt * Math.PI) / 180, (azimuth * Math.PI) / 180]
  return starLight({ x: Math.sin(t) * Math.cos(a), y: Math.cos(t), z: Math.sin(t) * Math.sin(a) })
}

describe('the star of a silky cabochon', () => {
  it('has six rays 60° apart, dark between them, brightest where they cross', () => {
    const ring = Array.from({ length: 360 }, (_, a) => at(15, a))
    const peaks = ring.flatMap((v, a) => (v > ring[(a + 359) % 360] && v >= ring[(a + 1) % 360] ? [a] : []))
    expect(peaks).toEqual([30, 90, 150, 210, 270, 330])
    expect(at(15, 60)).toBeLessThan(0.01 * at(15, 30))
    expect(at(0, 0)).toBeCloseTo(3, 9) // all three bands at once
    expect(at(40, 30)).toBeLessThan(at(15, 30))
  })

  it('is the same from above and below, and turns with the stone', () => {
    expect(starLight({ x: 0, y: -1, z: 0 })).toBe(starLight({ x: 0, y: 1, z: 0 }))
    const star = createStarInputs()
    const quarter = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)
    orientStar(star, quarter)
    expect(star.axis.distanceTo(new THREE.Vector3(0, 0, 1))).toBeLessThan(1e-9)
    star.needles.forEach((n, i) => {
      expect(n.dot(star.axis)).toBeCloseTo(0, 9)
      expect(n.x).toBeCloseTo(NEEDLES[i].x, 9)
    })
  })

  it('finds the places in three’s physical shader where it goes', () => {
    const material = new THREE.MeshPhysicalMaterial()
    addStar(material, createStarInputs())
    const { fragmentShader } = THREE.ShaderLib.physical
    const shader = { uniforms: {}, fragmentShader, vertexShader: '' }
    material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer)
    expect(shader.fragmentShader).toContain('uniform vec3 starNeedles[3];')
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += starColor')
    expect(shader.uniforms).toHaveProperty('starStrength')
  })
})
