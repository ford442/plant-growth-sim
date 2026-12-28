import * as THREE from 'three'
import { STEM_PBR, WOOD_GIRTH, type PlantColors } from './plantColors'

/**
 * The branch material of either renderer, behind one interface: this file is the classic
 * one, `tsl/barkNodeMaterial.ts` the node one. Both read the `taper` and `girth` instance
 * attributes `PlantLayers` fills, and both ramp from the twig colour to the stem colour
 * with girth.
 */
export interface BarkMaterial {
  readonly material: THREE.Material
  /** Push the plant's colours in. Never recompiles. */
  update(colors: PlantColors): void
  dispose(): void
}

/** Texels on a side, and how strongly the ridges tilt the surface. */
const SIZE = 64
const RELIEF = 2.2

/**
 * Height of the bark at (u, v) ∈ [0, 1)², tiling in both: ridges along v that waver as they
 * climb, broken by a few cross cracks. Pure.
 */
export function barkHeight(u: number, v: number): number {
  const TAU = Math.PI * 2
  const waver = 0.05 * Math.sin(TAU * (v + 0.2)) + 0.03 * Math.sin(TAU * (2 * v + u))
  const ridge = Math.abs(Math.sin(Math.PI * 4 * (u + waver)))
  const crack = Math.pow(0.5 + 0.5 * Math.sin(TAU * (3 * v + 2 * Math.sin(TAU * u))), 6)
  return Math.sqrt(ridge) - 0.35 * crack
}

let ridges: THREE.DataTexture | null = null

/** The small tiling normal map every classic bark shares; made once, it lives for the page. */
function barkNormalMap(): THREE.DataTexture {
  if (ridges) return ridges
  const data = new Uint8Array(SIZE * SIZE * 4)
  const d = 1 / SIZE
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x * d
      const v = y * d
      const n = new THREE.Vector3(
        (barkHeight(u - d, v) - barkHeight(u + d, v)) * RELIEF,
        (barkHeight(u, v - d) - barkHeight(u, v + d)) * RELIEF * 0.4,
        1,
      ).normalize()
      data.set([(n.x * 0.5 + 0.5) * 255, (n.y * 0.5 + 0.5) * 255, (n.z * 0.5 + 0.5) * 255, 255], (y * SIZE + x) * 4)
    }
  }
  ridges = new THREE.DataTexture(data, SIZE, SIZE)
  ridges.wrapS = ridges.wrapT = THREE.RepeatWrapping
  ridges.magFilter = THREE.LinearFilter
  ridges.minFilter = THREE.LinearMipmapLinearFilter
  ridges.generateMipmaps = true
  // a trunk is mostly seen at a glancing angle, where trilinear alone blurs the ridges flat
  ridges.anisotropy = 8 // three lowers it to what the device has
  ridges.needsUpdate = true
  return ridges
}

/** Swap one chunk of a built-in shader; a chunk that is not there is a three upgrade that needs a look. */
function patch(source: string, chunk: string, replacement: string): string {
  if (!source.includes(chunk)) throw new Error(`barkMaterial: three's shader no longer has ${chunk}`)
  return source.replace(chunk, replacement)
}

/** The cylinder narrows toward its end before the instance matrix places it. */
const NARROW = 'transformed.xz *= mix(1.0, taper, position.y);'

/**
 * `MeshStandardMaterial` with three additions: the cylinder narrows by `taper`, the colour
 * ramps from twig to stem by `girth`, and the bark's normal map fades in with it. The map
 * repeats around a branch by its girth and runs on along it in plant space, so a ridge is
 * the same size on a trunk as on a bough and carries on across segments.
 *
 * The shadow pass keeps three's own depth material, so a shadow is cast by the untapered
 * cylinder. While only the ground receives it the difference is under a shadow texel; a plant
 * that receives its own shadows needs {@link createBarkDepthMaterial}.
 */
export function createBarkMaterial(colors: PlantColors): BarkMaterial {
  const twig = { value: new THREE.Color(colors.twig) }
  const material = new THREE.MeshStandardMaterial({ name: 'bark', color: colors.stem, normalMap: barkNormalMap(), ...STEM_PBR })
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uTwig'] = twig
    let vs = patch(shader.vertexShader, '#include <common>', `#include <common>
      attribute float taper;
      attribute float girth;
      varying float vWood;`)
    vs = patch(vs, '#include <uv_vertex>', `#include <uv_vertex>
      vWood = smoothstep(${WOOD_GIRTH[0].toFixed(2)}, ${WOOD_GIRTH[1].toFixed(2)}, girth);
      #ifdef USE_INSTANCING
        float barkAround = max(1.0, floor(girth * 0.3 + 0.5));
        float barkRadius = length(instanceMatrix[0].xyz);
        float barkAlong = dot(instanceMatrix[3].xyz, normalize(instanceMatrix[1].xyz)) + uv.y * length(instanceMatrix[1].xyz);
        // square on the surface: one tile is 2πr / barkAround wide, and twice as long
        vNormalMapUv = vec2(uv.x * barkAround, barkAlong * barkAround / (12.566 * max(barkRadius, 1e-6)));
      #endif`)
    vs = patch(vs, '#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      // a cone's side faces up its own slope; the caps (normal ±y) stay flat
      objectNormal.y += (1.0 - taper) * (1.0 - abs(objectNormal.y));`)
    vs = patch(vs, '#include <begin_vertex>', `#include <begin_vertex>
      ${NARROW}`)
    let fs = patch(shader.fragmentShader, '#include <common>', `#include <common>
      uniform vec3 uTwig;
      varying float vWood;`)
    fs = patch(fs, '#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = mix(uTwig, diffuseColor.rgb, vWood);`)
    fs = patch(fs, '#include <normal_fragment_maps>', patch(THREE.ShaderChunk.normal_fragment_maps, 'mapN.xy *= normalScale;', 'mapN.xy *= normalScale * vWood;'))
    shader.vertexShader = vs
    shader.fragmentShader = fs
  }
  material.customProgramCacheKey = () => 'plant-bark'
  return {
    material,
    update(c) {
      material.color.set(c.stem)
      twig.value.set(c.twig)
    },
    dispose: () => material.dispose(),
  }
}

/**
 * The bark's caster with the taper in it (classic renderer: `mesh.customDepthMaterial`), for a
 * plant that receives shadows. Without it every narrowing branch stands in the shadow of its own
 * untapered cylinder. The node renderer casts with the bark's own `positionNode`.
 */
export function createBarkDepthMaterial(): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({ name: 'bark-shadow' })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = patch(shader.vertexShader, '#include <common>', `#include <common>
      attribute float taper;`)
    shader.vertexShader = patch(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
      ${NARROW}`)
  }
  material.customProgramCacheKey = () => 'plant-bark-shadow'
  return material
}
