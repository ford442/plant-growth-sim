/**
 * TSL gem material — optical look per gemstone (gem epic #1, issue #15).
 *
 * LOAD ONLY VIA DYNAMIC `import()` (see `useGemMaterial.ts`): this module
 * statically imports `three/webgpu` and `three/tsl`, and node materials only
 * compile on `WebGPURenderer` (callers check `describeRenderer()` first).
 *
 * A `MeshPhysicalNodeMaterial` (transmission, IOR, dispersion, Beer–Lambert
 * attenuation — all read from the plain material properties, which the view
 * updates each frame without recompiling) plus what the classic material
 * cannot do:
 *
 *  - pleochroism    per ray: the eye's ray is refracted into the stone and its angle to
 *                   the c-axis picks between the ordinary- and extraordinary-ray
 *                   colours, for the surface tint and for the absorption
 *  - asterism       a silky cabochon's six-rayed star (`../asterism.ts`)
 *  - inclusions     one procedural scene per gem, in habit-local coordinates
 *                   (`positionGeometry`: unit equivalent radius, c = +Y), so
 *                   they stay put inside each instance as it grows:
 *                   veils · colour zoning · pinpoints · rutile silk · jardin · cleavage
 *  - fluorescence   dopant glow, strongest where light enters (facing the key light)
 *  - incandescence  blackbody glow from the inside of a hot crystal (less at grazing angles)
 *  - frost          etch-pit roughness while dissolving
 *
 * All inputs are uniforms (`update()`); only the inclusion kind and the options are
 * fixed at creation — the material is rebuilt with the gemstone, as the views are.
 */
import { Color, FrontSide, Vector3 } from 'three'
import type { InstancedBufferAttribute } from 'three'
import { MeshPhysicalNodeMaterial, type Node } from 'three/webgpu'
import {
  Fn,
  abs,
  cameraPosition,
  dot,
  float,
  floor,
  fract,
  hash,
  instancedDynamicBufferAttribute,
  length,
  max,
  mix,
  modelWorldMatrix,
  mx_fractal_noise_float,
  mx_noise_float,
  normalView,
  normalWorld,
  normalize,
  positionGeometry,
  positionViewDirection,
  positionWorld,
  pow,
  refract,
  smoothstep,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { GemAppearance } from '../../../simulation/GemOptics'
import type { InclusionKind } from '../../../simulation/GemstonePresets'
import { CUT_SCATTER, FADE, SHARPNESS, SILK_SCATTER, type StarInputs } from '../asterism'

/** A cut stone fills the view its crystal had: draw its inclusions this much finer. */
const CUT_DETAIL = 2.2

export interface GemNodeOptions {
  /** Instanced crystals: each instance's c-axis, in the mesh's frame. Without it c is the mesh's +Y. */
  axes?: InstancedBufferAttribute | undefined
  /** A cut stone: shaded with its own normals, and with a star where it has one. */
  star?: StarInputs | undefined
}

export interface GemNodeMaterial {
  readonly material: MeshPhysicalNodeMaterial
  update(a: GemAppearance, frost: number): void
  /** Where a cut stone lies in its crystal, in crystal radii: the inclusions are the crystal's. `silk` (0–1) makes it translucent. */
  place(scale: number, offset: readonly number[], silk: number): void
  dispose(): void
}

type N = Node<'float'>

/** Inclusion field for one gem: `mask` (0–1 where there is something), plus how it shades. */
interface InclusionNodes {
  /** multiplies the base colour (dark solids, colour bands) */
  shade: N
  /** subtracted from transmission (milky veils, mossy jardin) */
  cloud: N
  /** added light (needles and cracks catching the key light) */
  glint: N
  /** thin-film interference strength (cleavage cracks) */
  film: N
}

function inclusionNodes(kind: InclusionKind, density: N, p: Node<'vec3'>): InclusionNodes {
  const zero = float(0)
  const one = float(1)
  switch (kind) {
    case 'veils': {
      // healed fractures: a few wavy sheets of fluid inclusions
      const warp = mx_noise_float(p.mul(2.2)).mul(0.6)
      const sheet = abs(fract(dot(p, vec3(0.55, 0.35, 0.76)).mul(2.5).add(warp)).sub(0.5))
      const veil = smoothstep(0.06, 0.0, sheet).mul(mx_noise_float(p.mul(9.0)).mul(0.5).add(0.5)).mul(density)
      return { shade: one, cloud: veil.mul(0.35), glint: veil.mul(0.12), film: zero }
    }
    case 'zoning': {
      // amethyst: colour concentrated in growth bands parallel to the rhombohedron faces
      const sector = abs(p.y).mul(0.7).add(length(p.xz).mul(0.5))
      const band = smoothstep(0.25, 0.75, abs(fract(sector.mul(4.0).add(mx_noise_float(p.mul(1.5)).mul(0.15))).sub(0.5)).mul(2.0))
      return { shade: mix(one, float(0.55), band.mul(density)), cloud: zero, glint: zero, film: zero }
    }
    case 'pinpoint': {
      // sparse tiny dark crystals (graphite / sulphide)
      const q = p.mul(11.0)
      const cell = floor(q)
      const keep = smoothstep(0.93, 0.97, hash(dot(cell, vec3(1.0, 57.0, 113.0))))
      const d = length(fract(q).sub(0.5))
      const dot_ = smoothstep(0.14, 0.06, d).mul(keep).mul(density)
      return { shade: mix(one, float(0.15), dot_), cloud: zero, glint: zero, film: zero }
    }
    case 'silk': {
      // rutile needles in the basal plane, three sets 60° apart (what makes star rubies)
      const xz = p.xz.mul(24.0)
      const needles = (dx: number, dy: number, seed: number) => {
        const dir = vec2(dx, dy)
        const across = dot(xz, vec2(dir.y.negate(), dir.x))
        const along = dot(xz, dir)
        const line = smoothstep(0.07, 0.0, abs(fract(across).sub(0.5)))
        const broken = smoothstep(0.35, 0.6, mx_noise_float(vec3(along.mul(0.15), floor(across), p.y.mul(6.0).add(seed))))
        return line.mul(broken)
      }
      const silk = max(max(needles(1, 0, 0), needles(0.5, 0.8660254, 3)), needles(-0.5, 0.8660254, 7))
      const s = silk.mul(density)
      return { shade: one, cloud: s.mul(0.25), glint: s.mul(0.45), film: zero }
    }
    case 'jardin': {
      // emerald "garden": mossy, branching fracture fillings
      const moss = mx_fractal_noise_float(p.mul(3.2), 4, 2.0, 0.5)
      const m = smoothstep(0.05, 0.35, moss).mul(density)
      return { shade: mix(one, float(0.6), m), cloud: m.mul(0.45), glint: zero, film: zero }
    }
    case 'cleavage': {
      // topaz: perfect {001} cleavage — flat cracks across c that flash interference colours
      const crack = smoothstep(0.035, 0.0, abs(fract(p.y.mul(3.5).add(mx_noise_float(p.mul(0.8)).mul(0.12))).sub(0.5)))
      const patch = smoothstep(0.0, 0.3, mx_noise_float(p.mul(2.5)))
      const c = crack.mul(patch).mul(density)
      return { shade: one, cloud: c.mul(0.15), glint: c.mul(0.25), film: c }
    }
  }
}

/** The star of `../asterism.ts` (same formula as its GLSL), in world space. */
function starNode(star: StarInputs, ior: N) {
  const strength = uniform(0).onRenderUpdate(() => star.strength.value)
  const [color, lamp, axis] = [uniform(star.color), uniform(star.light), uniform(star.axis)]
  const needles = star.needles.map((n) => uniform(n))
  return Fn(() => {
    const eta = float(1).div(ior)
    const toEye = normalize(cameraPosition.sub(positionWorld))
    const h = normalize(refract(toEye.negate(), normalWorld, eta).add(refract(lamp.negate(), normalWorld, eta)).negate())
    const band = (needle: Node<'vec3'>) => {
      const along = dot(h, needle)
      return pow(max(0, float(1).sub(along.mul(along))), SHARPNESS)
    }
    const bands = band(needles[0]).add(band(needles[1])).add(band(needles[2]))
    const lit = smoothstep(0, 0.3, dot(normalWorld, lamp))
    return color.mul(strength.mul(bands).mul(pow(abs(dot(h, axis)), FADE)).mul(lit))
  })()
}

export function createGemNodeMaterial(kind: InclusionKind, { axes, star }: GemNodeOptions = {}): GemNodeMaterial {
  const uAlong = uniform(new Color('#ffffff'))
  const uAcross = uniform(new Color('#ffffff'))
  const uInclusions = uniform(0)
  const uFluor = uniform(0)
  const uFluorColor = uniform(new Color('#000000'))
  const uGlow = uniform(0)
  const uGlowColor = uniform(new Color('#000000'))
  const uFrost = uniform(0)
  const uRoughness = uniform(0.03)
  const uIor = uniform(1.5)
  const uScale = uniform(1)
  const uSilk = uniform(0)
  const uOffset = uniform(new Vector3())

  const inc = inclusionNodes(kind, uInclusions, positionGeometry.mul(uScale).add(uOffset))
  // 1 head-on, 0 at grazing angles
  const facing = Fn(() => abs(dot(normalize(normalView), positionViewDirection)))()

  // the eye's ray once inside the stone, against the c-axis: 1 looking down c, 0 across it
  const cAxis = axes ? instancedDynamicBufferAttribute<'vec3'>(axes, 'vec3') : vec3(0, 1, 0)
  const cWorld = varying(modelWorldMatrix.mul(vec4(cAxis, 0)).xyz)
  const toEye = normalize(cameraPosition.sub(positionWorld))
  const tint = Fn(() => {
    const inside = refract(toEye.negate(), normalWorld, float(1).div(uIor))
    const alongC = dot(inside, normalize(cWorld))
    return mix(uAcross, uAlong, alongC.mul(alongC))
  })()

  const baseColor = Fn(() => {
    // the colour mostly comes from absorption (attenuationColor); keep the surface tint light
    return mix(vec3(1, 1, 1), tint, mix(0.55, 1, uSilk)).mul(inc.shade)
  })()

  const emissive = Fn(() => {
    const fluor = uFluorColor.mul(uFluor).mul(facing.mul(0.6).add(0.4)).mul(0.35)
    const glow = uGlowColor.mul(uGlow).mul(facing.mul(0.7).add(0.3))
    const glint = vec3(1, 0.97, 0.92).mul(inc.glint).mul(0.35)
    // light scattered inside the stone, in the colour of the face you look through
    const body = tint.mul(inc.shade).mul(star ? CUT_SCATTER : 0.14)
    const light = fluor.add(glow).add(glint).add(body)
    return star ? light.add(starNode(star, uIor)) : light
  })()

  const etch = Fn(() => smoothstep(-0.2, 0.6, mx_noise_float(positionGeometry.mul(28.0))))()

  const material = new MeshPhysicalNodeMaterial()
  material.side = FrontSide
  material.transmission = 0.96
  material.thickness = 1
  material.attenuationDistance = 1
  material.flatShading = !star
  material.color.set('#ffffff')

  material.colorNode = baseColor
  material.emissiveNode = emissive
  material.attenuationColorNode = tint
  material.roughnessNode = mix(uRoughness, float(0.55), uFrost.mul(etch.mul(0.6).add(0.4)))
  material.transmissionNode = float(0.96).sub(uSilk.mul(SILK_SCATTER)).sub(inc.cloud).sub(uFrost.mul(0.2)).clamp(0.3, 1)
  material.clearcoatRoughnessNode = mix(float(0.05), float(0.5), uFrost)
  if (kind === 'cleavage') {
    material.iridescenceNode = inc.film
    material.iridescenceIOR = 1.33 // air / fluid film in the crack
    material.iridescenceThicknessMinimum = 180
    material.iridescenceThicknessMaximum = 650
  }

  return {
    material,
    update(a, frost) {
      uAlong.value.set(a.alongC)
      uAcross.value.set(a.acrossC)
      uInclusions.value = a.inclusions
      uFluor.value = a.fluorescence
      uFluorColor.value.set(a.fluorescenceColor)
      uGlow.value = a.incandescence
      uGlowColor.value.set(a.incandescenceColor)
      uFrost.value = frost
      uRoughness.value = a.roughness
      uIor.value = a.ior
    },
    place(scale, offset, silk) {
      uSilk.value = silk
      uScale.value = scale * CUT_DETAIL
      uOffset.value.set(offset[0], offset[1], offset[2]).multiplyScalar(CUT_DETAIL)
    },
    dispose() {
      material.dispose()
    },
  }
}
