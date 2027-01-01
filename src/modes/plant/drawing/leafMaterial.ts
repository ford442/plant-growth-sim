import * as THREE from 'three'
import { LEAF_LOOK, SENESCENT, type LeafAppearance } from './leafAppearance'
import { LEAF_PBR } from './plantColors'

/** The leaf of either renderer, behind one interface: this file is the classic one, `tsl/leafNodeMaterial.ts` the node one. */
export interface LeafMaterial {
  readonly material: THREE.Material
  /**
   * Push the current appearance in. `baseColor` is the species' healthy leaf colour. Never
   * recompiles and allocates nothing: call it every frame.
   */
  update(appearance: LeafAppearance, baseColor: string, wetness: number): void
  dispose(): void
}

const f = (x: number) => x.toFixed(4)
const rgb = (c: readonly number[]) => `vec3(${c.map(f).join(', ')})`
const L = LEAF_LOOK

/** Midrib and side veins from the blade's UVs (u across, midrib at 0.5; v base → tip), 0–1. Gone before they are too fine for a pixel. */
const VEINS = /* glsl */ `
  float leafVeins(vec2 uv) {
    float fromMid = abs(uv.x - 0.5);
    float midrib = 1.0 - smoothstep(0.0, 0.035, fromMid);
    float along = uv.y * ${f(L.veins)} - fromMid * ${f(L.slant)};
    float wave = fract(along);
    float lateral = 1.0 - smoothstep(0.0, 0.07, min(wave, 1.0 - wave));
    float inside = 1.0 - smoothstep(0.3, 0.5, fromMid);
    return max(midrib, lateral * inside * 0.7) * (1.0 - smoothstep(0.08, 0.3, fwidth(uv.y) * ${f(L.veins)}));
  }`

/**
 * The classic (WebGL) leaf: `MeshStandardMaterial` that reads the two per-leaf attributes
 * `PlantLayers` fills, the same ones the TSL leaf reads: `leafTone` its brightness, and
 * `leafSeason` the pigment that shows as the green goes.
 *
 * With `detail` it also draws what {@link LeafAppearance} says: veins that stay green longest,
 * light coming through a leaf with the sun behind it, and a wet sheen, by the numbers of
 * {@link LEAF_LOOK} that the TSL leaf uses too. Without (the `low` tier) water and pigment tint
 * the leaf as a whole, in the material's own colour and roughness, and the shader is the short one.
 */
export function createLeafMaterial(baseColor: string, detail = true): LeafMaterial {
  const material = new THREE.MeshStandardMaterial({ name: 'leaf', color: baseColor, side: THREE.DoubleSide, ...LEAF_PBR })
  const chlorophyll = { value: 1 }
  const wetness = { value: 0 }
  const translucency = { value: 1 }
  const healthy = new THREE.Color(baseColor)
  const dry = new THREE.Color(SENESCENT)

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uChlorophyll: chlorophyll, uWetness: wetness, uTranslucency: translucency, uSenescent: { value: dry } })
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
      attribute vec4 leafSeason;
      attribute float leafTone;
      varying vec4 vLeafSeason;
      varying float vLeafTone;
      varying vec2 vLeafUv;`)
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      vLeafSeason = leafSeason;
      vLeafTone = leafTone;
      vLeafUv = uv;`)
    let fs = patch(shader.fragmentShader, '#include <common>', `#include <common>
      varying vec4 vLeafSeason;
      varying float vLeafTone;
      varying vec2 vLeafUv;
      ${detail ? `uniform float uChlorophyll;
      uniform float uWetness;
      uniform float uTranslucency;
      uniform vec3 uSenescent;
      ${VEINS}` : ''}`)
    if (!detail) {
      shader.fragmentShader = patch(fs, '#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vLeafSeason.rgb, vLeafSeason.a) * vLeafTone;`)
      return
    }
    fs = patch(fs, '#include <color_fragment>', `#include <color_fragment>
      float veins = leafVeins(vLeafUv);
      // veins keep their pigment as the blade yellows, and turn last in autumn
      float green = clamp(uChlorophyll + veins * 0.35 * (1.0 - uChlorophyll), 0.0, 1.0);
      float turned = vLeafSeason.a * mix(1.0, vLeafSeason.a, veins * 0.7);
      vec3 blade = mix(mix(uSenescent, diffuseColor.rgb, green), vLeafSeason.rgb, turned);
      blade = mix(blade, mix(blade, ${rgb(L.vein)}, ${f(L.veinTint)}), veins * ${f(L.veinShare)});
      // a film of water darkens a leaf and makes it smooth
      diffuseColor.rgb = blade * vLeafTone * (1.0 - ${f(L.wetDarkening)} * uWetness);`)
    fs = patch(fs, '#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, ${f(L.wetRoughness)}, uWetness);`)
    fs = patch(fs, '#include <lights_fragment_begin>', `#include <lights_fragment_begin>
      #if NUM_DIR_LIGHTS > 0
        // the sun through the blade; \`directLight\` is still the last directional one, in its shadow if it has one
        float behind = pow(saturate(dot(geometryViewDir, -normalize(directLight.direction + geometryNormal * ${f(L.distortion)}))), ${f(L.power)}) * ${f(L.scale)};
        reflectedLight.directDiffuse += (behind + ${f(L.ambient)}) * ${f(L.attenuation)} * uTranslucency * directLight.color * diffuseColor.rgb * ${rgb(L.through)};
      #endif`)
    shader.fragmentShader = fs
  }
  material.customProgramCacheKey = () => (detail ? 'plant-leaf' : 'plant-leaf-plain')

  let base = baseColor
  return {
    material,
    update(a, color, wet) {
      if (color !== base) healthy.set((base = color))
      if (detail) {
        material.color.copy(healthy)
        chlorophyll.value = a.chlorophyll
        wetness.value = wet
        translucency.value = a.translucency
      } else {
        material.color.lerpColors(dry, healthy, a.chlorophyll).multiplyScalar(1 - L.wetDarkening * wet)
        material.roughness = LEAF_PBR.roughness + (L.wetRoughness - LEAF_PBR.roughness) * wet
      }
    },
    dispose: () => material.dispose(),
  }
}

/** Swap one chunk of a built-in shader; a chunk that is not there is a three upgrade that needs a look. */
function patch(source: string, chunk: string, replacement: string): string {
  if (!source.includes(chunk)) throw new Error(`leafMaterial: three's shader no longer has ${chunk}`)
  return source.replace(chunk, replacement)
}
