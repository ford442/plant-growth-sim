import * as THREE from 'three'
import { LEAF_PBR } from './plantColors'

/**
 * The classic (WebGL) leaf: `MeshStandardMaterial` that reads the two per-leaf attributes
 * `PlantLayers` fills, the same ones the TSL leaf reads (`tsl/leafNodeMaterial.ts`):
 * `leafTone` its brightness, and `leafSeason` the pigment that shows as the green goes.
 */
export function createLeafMaterial(color: string): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ name: 'leaf', color, side: THREE.DoubleSide, ...LEAF_PBR })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
      attribute vec4 leafSeason;
      attribute float leafTone;
      varying vec4 vLeafSeason;
      varying float vLeafTone;`)
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vLeafSeason = leafSeason;
      vLeafTone = leafTone;`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <common>', `#include <common>
      varying vec4 vLeafSeason;
      varying float vLeafTone;`)
    shader.fragmentShader = patch(shader.fragmentShader, '#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = mix(diffuseColor.rgb, vLeafSeason.rgb, vLeafSeason.a) * vLeafTone;`)
  }
  material.customProgramCacheKey = () => 'plant-leaf'
  return material
}

/** Swap one chunk of a built-in shader; a chunk that is not there is a three upgrade that needs a look. */
function patch(source: string, chunk: string, replacement: string): string {
  if (!source.includes(chunk)) throw new Error(`leafMaterial: three's shader no longer has ${chunk}`)
  return source.replace(chunk, replacement)
}
