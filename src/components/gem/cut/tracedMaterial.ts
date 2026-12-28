/**
 * The high-quality look of a faceted stone: drei's `MeshRefractionMaterial`, which follows each
 * ray through the stone with three-mesh-bvh until it finds a facet it can leave by, and looks up
 * the environment there. What a gem adds to it is patched into its shader (`PATCHES`):
 *
 *  - depth: log depth, where that is what the renderer fell back to (`rendering/depthBuffer.ts`), or
 *    it would not sort with the rest of the scene. Nothing with a reversed depth buffer
 *  - absorption along the ray's real path, by its direction to the c-axis (pleochroism) and by the
 *    growth zones it crosses (`zoneProfile`): bands and a cloudy rim are seen *through* the stone
 *  - a Fresnel reflection off the outside, and a small moving lamp for the facets to catch
 *
 * Classic renderer only (hand-written GLSL). The stone's own geometry must be in its crystal's
 * frame, c = +Y, about 2 units across (`cutGeometry`).
 */
import { MeshRefractionMaterial } from '@react-three/drei/materials/MeshRefractionMaterial'
import * as THREE from 'three'
import { MeshBVH, MeshBVHUniformStruct, SAH } from 'three-mesh-bvh'
import { dot, type Polyhedron } from '../../../simulation/CrystalHabit'
import type { GemAppearance } from '../../../simulation/GemOptics'
import type { GemstoneDef } from '../../../simulation/GemstonePresets'
import type { CutFit } from '../../../simulation/lapidary/fit'
import type { ZoneProfile } from '../../../simulation/lapidary/zoning'

/** Faces of the rough the shader knows of: more than any habit here shows. */
const MAX_FACES = 40

type Patch = readonly [anchor: string, replacement: string]

const VERTEX_PATCHES: readonly Patch[] = [
  ['#include <color_pars_vertex>', '#include <common>\n#include <color_pars_vertex>\n#include <logdepthbuf_pars_vertex>'],
  [
    'gl_Position = projectionMatrix * viewMatrix * modelMatrix * transformedPosition;',
    'gl_Position = projectionMatrix * viewMatrix * modelMatrix * transformedPosition;\n#include <logdepthbuf_vertex>',
  ],
]

const FRAGMENT_PATCHES: readonly Patch[] = [
  // for environments that are not cubes, which this one always is; three dropped the chunk in r188
  ['#include <cube_uv_reflection_fragment>', ''],
  [
    'float fresnelFunc(',
    /* glsl */ `
  #include <logdepthbuf_pars_fragment>
  // rows: across c, along c; texels from the crystal's centre outwards: absorption per mm, inclusions
  uniform sampler2D zoneMap;
  uniform vec4 roughFaces[${MAX_FACES}]; // outward normal, 1 / distance (per mm)
  uniform int roughFaceCount;
  uniform vec3 stoneOffset; // mm
  uniform float stoneScale; // mm per unit
  uniform vec3 cloudColor;
  uniform vec3 bodyGlow;
  uniform float envIntensity;
  uniform vec3 lampDirection;
  uniform vec3 lampColor;

  vec3 gemAbsorbed;
  float gemCloud;
  bool gemClouding;

  float gemHash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float gemNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(gemHash(i), gemHash(i + vec3(1, 0, 0)), f.x), mix(gemHash(i + vec3(0, 1, 0)), gemHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(gemHash(i + vec3(0, 0, 1)), gemHash(i + vec3(1, 0, 1)), f.x), mix(gemHash(i + vec3(0, 1, 1)), gemHash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }

  // one straight stretch of a ray inside the stone, crystal frame
  void gemStretch(vec3 origin, vec3 direction, float dist) {
    float alongC = direction.y * direction.y;
    int last = textureSize(zoneMap, 0).x - 1;
    vec4 sum = vec4(0.0);
    for (int s = 0; s < 3; s++) {
      vec3 unit = origin + direction * dist * (float(s) + 0.5) / 3.0;
      vec3 p = unit * stoneScale + stoneOffset;
      float depth = 0.0;
      for (int i = 0; i < roughFaceCount; i++) depth = max(depth, dot(roughFaces[i].xyz, p) * roughFaces[i].w);
      int at = min(int(depth * float(last + 1)), last);
      vec4 here = mix(texelFetch(zoneMap, ivec2(at, 0), 0), texelFetch(zoneMap, ivec2(at, 1), 0), alongC);
      if (gemClouding) here.a *= smoothstep(0.35, 0.8, gemNoise(unit * 4.0) * 0.65 + gemNoise(unit * 11.0) * 0.35);
      sum += here;
    }
    gemAbsorbed += sum.rgb / 3.0 * dist * stoneScale;
    if (gemClouding) gemCloud += sum.a / 3.0 * dist;
  }

  float fresnelFunc(`,
  ],
  ['vec3 rayOrigin = ro;', 'vec3 rayOrigin = ro;\n    gemAbsorbed = vec3(0.0);'],
  ['vec3 hitPos = rayOrigin', 'gemStretch(rayOrigin, rayDirection, max(dist, 0.0));\n      vec3 hitPos = rayOrigin'],
  ['void main() {', /* glsl */ `// what a ray that has left the stone sees. A stone is set in something, so little comes from
  // below, as in \`lightReturn\`: the light it leaks downwards is dark, and that is its contrast
  vec3 gemLight(vec3 direction, vec3 smoothDirection) {
    float sky = mix(0.25, 1.0, smoothstep(-0.25, 0.45, direction.y));
    return textureGradient(envMap, direction, smoothDirection).rgb * (envIntensity * sky)
      + lampColor * pow(max(dot(direction, lampDirection), 0.0), 1400.0);
  }

  void main() {
    #include <logdepthbuf_fragment>`],
  // the three colours are traced one after another: keep what each one's own path absorbed
  [
    'vec3 rayDirectionG = totalInternalReflection(rayOrigin, rayDirection, normal, max(ior, 1.0), vModelMatrixInverse);',
    'gemCloud = 0.0;\n      gemClouding = true;\n      vec3 rayDirectionG = totalInternalReflection(rayOrigin, rayDirection, normal, max(ior, 1.0), vModelMatrixInverse);\n      gemClouding = false;\n      vec3 kept = exp(-gemAbsorbed);',
  ],
  ['max(ior * (1.0 - aberrationStrength), 1.0), vModelMatrixInverse);', 'max(ior * (1.0 - aberrationStrength), 1.0), vModelMatrixInverse);\n        kept.r = exp(-gemAbsorbed.r);'],
  ['max(ior * (1.0 + aberrationStrength), 1.0), vModelMatrixInverse);', 'max(ior * (1.0 + aberrationStrength), 1.0), vModelMatrixInverse);\n        kept.b = exp(-gemAbsorbed.b);'],
  ['textureGradient(envMap, rayDirectionR, directionCamPerfect).r;', 'gemLight(rayDirectionR, directionCamPerfect).r;'],
  ['textureGradient(envMap, rayDirectionG, directionCamPerfect).g;', 'gemLight(rayDirectionG, directionCamPerfect).g;'],
  ['textureGradient(envMap, rayDirectionB, directionCamPerfect).b;', 'gemLight(rayDirectionB, directionCamPerfect).b;'],
  ['diffuseColor.rgb *= vec3(finalColorR, finalColorG, finalColorB);', 'diffuseColor.rgb *= vec3(finalColorR, finalColorG, finalColorB) * kept;\n      diffuseColor.rgb = mix(diffuseColor.rgb, cloudColor, 1.0 - exp(-0.45 * gemCloud)) + bodyGlow;'],
  [
    'float nFresnel = fresnelFunc(viewDirection, normal) * fresnel;',
    /* glsl */ `float f0 = pow((ior - 1.0) / (ior + 1.0), 2.0);
    float nFresnel = f0 + (1.0 - f0) * pow(1.0 - clamp(-dot(viewDirection, normal), 0.0, 1.0), 5.0);
    vec3 mirrored = reflect(viewDirection, normal);
    vec3 glare = gemLight(mirrored, directionCamPerfect) * 0.45; // or the table would hide the stone`,
  ],
  ['mix(diffuseColor.rgb, vec3(1.0), nFresnel)', 'mix(diffuseColor.rgb, glare, nFresnel)'],
]

/** Apply each patch to its one anchor. Throws if drei's shader no longer has it. */
export function patchShader(source: string, patches: readonly Patch[]): string {
  let out = source
  for (const [anchor, replacement] of patches) {
    if (out.split(anchor).length !== 2) throw new Error(`MeshRefractionMaterial changed: expected exactly one "${anchor}"`)
    out = out.replace(anchor, () => replacement)
  }
  return out
}

const uniforms = () => ({
  zoneMap: { value: null as THREE.DataTexture | null },
  roughFaces: { value: Array.from({ length: MAX_FACES }, () => new THREE.Vector4()) },
  roughFaceCount: { value: 0 },
  stoneOffset: { value: new THREE.Vector3() },
  stoneScale: { value: 1 },
  cloudColor: { value: new THREE.Color() },
  bodyGlow: { value: new THREE.Color() },
  envIntensity: { value: 1 },
  lampDirection: { value: new THREE.Vector3(0, 1, 0) },
  lampColor: { value: new THREE.Color(0, 0, 0) },
})

export class TracedGemMaterial {
  readonly material: InstanceType<typeof MeshRefractionMaterial>
  private readonly gem = uniforms()
  private readonly bvh = new MeshBVHUniformStruct()

  constructor() {
    const m = new MeshRefractionMaterial() as InstanceType<typeof MeshRefractionMaterial>
    m.name = 'gem:traced'
    m.vertexShader = patchShader(m.vertexShader, VERTEX_PATCHES)
    m.fragmentShader = patchShader(m.fragmentShader, FRAGMENT_PATCHES)
    Object.assign(m.uniforms, this.gem)
    m.defines = {
      ENVMAP_TYPE_CUBEM: '',
      CHROMATIC_ABERRATIONS: '',
    }
    m.bvh = this.bvh
    this.material = m
  }

  /** A new shape. `geometry` is non-indexed, as `cutGeometry` makes it; it is not touched. */
  setGeometry(geometry: THREE.BufferGeometry): void {
    this.bvh.updateFrom(new MeshBVH(geometry.clone(), { strategy: SAH }))
  }

  /** Where the stone lies in its rough, and what it is made of there. */
  setStone(def: GemstoneDef, fit: CutFit, rough: Polyhedron, zones: ZoneProfile, a: GemAppearance): void {
    const { gem, material } = this
    gem.stoneOffset.value.set(...fit.offset)
    gem.stoneScale.value = fit.scale
    gem.roughFaceCount.value = Math.min(MAX_FACES, rough.faces.length)
    rough.faces.slice(0, MAX_FACES).forEach((f, i) => gem.roughFaces.value[i].set(...f.normal, 1 / Math.max(1e-6, dot(f.normal, f.verts[0]))))

    const size = zones.samples * 4
    if (gem.zoneMap.value?.image.width !== zones.samples) {
      gem.zoneMap.value?.dispose()
      gem.zoneMap.value = new THREE.DataTexture(new Float32Array(size * 2), zones.samples, 2, THREE.RGBAFormat, THREE.FloatType)
    }
    const data = gem.zoneMap.value!.image.data as Float32Array
    data.set(zones.across)
    data.set(zones.along, size)
    gem.zoneMap.value!.needsUpdate = true

    material.ior = a.ior
    // red and blue either side of the index by half the true dispersion. `GemAppearance.dispersion`
    // is exaggerated for materials that refract once; here every bounce adds to the spread
    material.aberrationStrength = def.optics.dispersion / 2 / a.ior
    // all of it is seen, not just the few percent a surface reflects: `envMapIntensity` is tuned for that
    gem.envIntensity.value = ENVIRONMENT
    // light scattered by inclusions comes out white, tinted by the stone around them
    gem.cloudColor.value.set(a.body).lerp(WHITE, 0.2).multiplyScalar(0.45)
    gem.bodyGlow.value
      .set(a.body)
      .multiplyScalar(0.08) // light scattered inside the stone
      .add(tmp.set(a.fluorescenceColor).multiplyScalar(a.fluorescence * 0.12))
      .add(tmp.set(a.incandescenceColor).multiplyScalar(a.incandescence))
  }

  /** Per frame. `lamp` is the unit direction to the moving light, `lampIntensity` 0 without one. */
  update(camera: THREE.Camera, width: number, height: number, environment: THREE.Texture, bounces: number, lamp: THREE.Vector3, lampIntensity: number): void {
    const m = this.material
    m.viewMatrixInverse = camera.matrixWorld
    m.projectionMatrixInverse = camera.projectionMatrixInverse
    m.resolution.set(width, height)
    m.bounces = bounces
    ;(m as unknown as { envMap: THREE.Texture }).envMap = environment
    this.gem.lampDirection.value.copy(lamp)
    this.gem.lampColor.value.setScalar(lampIntensity)
  }

  dispose(): void {
    this.material.dispose()
    this.bvh.dispose()
    this.gem.zoneMap.value?.dispose()
  }
}

/** Exposure of the environment seen through the stone. */
const ENVIRONMENT = 0.5
const WHITE = new THREE.Color('#ffffff')
const tmp = new THREE.Color()
