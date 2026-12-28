import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { barkHeight, createBarkDepthMaterial, createBarkMaterial } from './barkMaterial'
import { plantsReceiveShadows } from './plantShadows'

describe('barkHeight', () => {
  it('tiles around the stem and along it, so the normal map shows no seam', () => {
    for (let i = 0; i <= 20; i++) {
      const x = i / 20
      expect(barkHeight(0, x)).toBeCloseTo(barkHeight(1, x), 6)
      expect(barkHeight(x, 0)).toBeCloseTo(barkHeight(x, 1), 6)
    }
  })
})

describe('bark materials', () => {
  const COLORS = { stem: '#000', twig: '#fff', leaf: '#0f0', healthyLeaf: '#0f0' }
  const compile = (material: THREE.Material, shader: { vertexShader: string; fragmentShader: string }) => {
    const program = { ...shader, uniforms: {} }
    material.onBeforeCompile(program as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer)
    return program.vertexShader
  }

  it('the shadow is cast by the same tapered cylinder that is drawn', () => {
    const taper = /transformed\.xz \*= [^;]+;/
    const bark = compile(createBarkMaterial(COLORS).material, THREE.ShaderLib.physical)
    const shadow = compile(createBarkDepthMaterial(), THREE.ShaderLib.depth)
    expect(shadow.match(taper)?.[0]).toBe(bark.match(taper)?.[0])
    expect(shadow).toContain('attribute float taper;')
  })

  it('the ridges are filtered along a glancing trunk', () => {
    const { material } = createBarkMaterial(COLORS)
    expect((material as THREE.MeshStandardMaterial).normalMap!.anisotropy).toBeGreaterThan(1)
  })

  it('plants receive shadows only when asked to', () => {
    expect(plantsReceiveShadows('')).toBe(false)
    expect(plantsReceiveShadows('?shadows=plants')).toBe(true)
  })
})
