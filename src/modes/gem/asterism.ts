/**
 * The six-rayed star of a silky cabochon, as both gem materials draw it.
 *
 * Rutile silk is needles lying in the basal plane in three directions 60° apart. A thin needle
 * throws light off to the side in every direction whose half-vector (between the light and the eye,
 * both inside the stone) is square to it, so on a dome each set of needles lights up as one bright
 * band, and the three bands cross where the c-axis points half-way between light and eye.
 *
 * The formula is written out three times: here (tested), in GLSL below for the classic material and
 * in TSL (`tsl/gemNodeMaterial.ts`). Keep them the same.
 */
import * as THREE from 'three'

/** Needle directions in the crystal's frame (c = +Y). */
export const NEEDLES: readonly THREE.Vector3[] = [0, 60, 120].map((deg) => {
  const a = (deg * Math.PI) / 180
  return new THREE.Vector3(Math.cos(a), 0, Math.sin(a))
})

/** How narrow a band is: its lobe is (1 − (h·needle)²)^SHARPNESS. */
export const SHARPNESS = 1800
/** The bands fade away from where they cross: (h·c)^FADE. */
export const FADE = 5

/** Light a cut stone's material scatters inside it, in its own colour: more than a crystal's, being polished all round. */
export const CUT_SCATTER = 0.3

/** How much of a fully silky stone's transmitted light is scattered on the way. */
export const SILK_SCATTER = 0.55

/** Brightness of the star for a half-vector inside the stone, crystal frame, unit length. */
export function starLight(h: { x: number; y: number; z: number }): number {
  let sum = 0
  for (const n of NEEDLES) {
    const along = h.x * n.x + h.z * n.z
    sum += Math.pow(Math.max(0, 1 - along * along), SHARPNESS)
  }
  return sum * Math.pow(Math.abs(h.y), FADE)
}

/** World-space inputs of the star, shared by the materials and moved by the view each frame. */
export interface StarInputs {
  /** 0–1 (`StoneGrade.star`); an object, so that it can be the uniform itself. */
  strength: { value: number }
  color: THREE.Color
  /** Unit direction to the lamp. */
  light: THREE.Vector3
  /** The crystal's c-axis and needle directions as the stone now lies. */
  axis: THREE.Vector3
  needles: [THREE.Vector3, THREE.Vector3, THREE.Vector3]
}

export const createStarInputs = (): StarInputs => ({
  strength: { value: 0 },
  color: new THREE.Color('#ffffff'),
  light: new THREE.Vector3(0, 1, 0),
  axis: new THREE.Vector3(0, 1, 0),
  needles: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()],
})

/** Lay the star's axes the way a stone (in its crystal's frame) is turned. */
export function orientStar(star: StarInputs, orientation: THREE.Quaternion): void {
  star.axis.set(0, 1, 0).applyQuaternion(orientation)
  star.needles.forEach((n, i) => n.copy(NEEDLES[i]).applyQuaternion(orientation))
}

/** Add the star to a classic physical material's emission. Call once, before it first compiles. */
export function addStar(material: THREE.MeshPhysicalMaterial, star: StarInputs): void {
  const uniforms = {
    starStrength: star.strength,
    starColor: { value: star.color },
    starLightDir: { value: star.light },
    starAxis: { value: star.axis },
    starNeedles: { value: star.needles },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
uniform float starStrength;
uniform vec3 starColor;
uniform vec3 starLightDir;
uniform vec3 starAxis;
uniform vec3 starNeedles[3];`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
if (starStrength > 0.0) {
  vec3 starN = inverseTransformDirection(normal, viewMatrix);
  vec3 starV = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
  vec3 starH = normalize(-refract(-starV, starN, 1.0 / ior) - refract(-starLightDir, starN, 1.0 / ior));
  float starSum = 0.0;
  for (int i = 0; i < 3; i++) {
    float along = dot(starH, starNeedles[i]);
    starSum += pow(max(0.0, 1.0 - along * along), ${SHARPNESS.toFixed(1)});
  }
  float starLit = smoothstep(0.0, 0.3, dot(starN, starLightDir));
  totalEmissiveRadiance += starColor * (starStrength * starSum * pow(abs(dot(starH, starAxis)), ${FADE.toFixed(1)}) * starLit);
}`,
      )
  }
  material.customProgramCacheKey = () => 'gem-star'
}
