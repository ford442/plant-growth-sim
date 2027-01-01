import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { LEAF_LOOK, leafAppearance } from './leafAppearance'
import { createLeafMaterial } from './leafMaterial'
import { LEAF_PBR } from './plantColors'

const HEALTHY = '#3d8b3d'
const weather = { waterStatus: 0.9, nutrientStatus: 0.9, light: 0.8, humidity: 0.5, precipitation: 0, wind: 1 }

/** The shader as three would hand it over, after the material has had its way with it. */
function compiled(detail: boolean) {
  const leaf = createLeafMaterial(HEALTHY, detail)
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard
  const shader = { vertexShader, fragmentShader, uniforms: {} as Record<string, { value: unknown }> }
  ;(leaf.material.onBeforeCompile as (s: typeof shader) => void)(shader)
  return { leaf, shader }
}

describe('the classic leaf', () => {
  it('finds every chunk it changes in three’s shader', () => {
    const { shader } = compiled(true)
    for (const part of ['leafVeins(vLeafUv)', 'uChlorophyll', 'uWetness', 'uTranslucency', 'directLight.color']) expect(shader.fragmentShader).toContain(part)
    expect(shader.vertexShader).toContain('vLeafUv = uv')
  })

  it('reads the numbers of leafAppearance()', () => {
    const { leaf, shader } = compiled(true)
    const a = leafAppearance({ ...weather, waterStatus: 0.15 })
    leaf.update(a, HEALTHY, 0.6)
    expect(shader.uniforms['uChlorophyll'].value).toBe(a.chlorophyll)
    expect(shader.uniforms['uTranslucency'].value).toBe(a.translucency)
    expect(shader.uniforms['uWetness'].value).toBe(0.6)
  })

  it('without detail leaves the shader short, and tints the whole leaf instead', () => {
    const { leaf, shader } = compiled(false)
    expect(shader.fragmentShader).not.toContain('leafVeins')
    expect(shader.fragmentShader).toContain('vLeafSeason')
    const material = leaf.material as THREE.MeshStandardMaterial
    leaf.update(leafAppearance(weather), HEALTHY, 0)
    const fresh = material.color.clone()
    expect(material.roughness).toBe(LEAF_PBR.roughness)
    leaf.update(leafAppearance(weather), HEALTHY, 1)
    expect(material.roughness).toBeCloseTo(LEAF_LOOK.wetRoughness)
    expect(material.color.g).toBeCloseTo(fresh.g * (1 - LEAF_LOOK.wetDarkening))
    leaf.update(leafAppearance({ ...weather, waterStatus: 0.1 }), HEALTHY, 0)
    expect(material.color.r / material.color.g).toBeGreaterThan(fresh.r / fresh.g) // yellower
  })

  it('compiles the two as two programs', () => {
    expect(compiled(true).leaf.material.customProgramCacheKey()).not.toBe(compiled(false).leaf.material.customProgramCacheKey())
  })
})
