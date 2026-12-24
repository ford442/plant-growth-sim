/**
 * TSL bark (docs/design/webgpu-tsl.md §4c).
 *
 * LOAD ONLY VIA DYNAMIC `import()` (see `useBarkMaterial.ts`): it statically imports
 * `three/webgpu` and `three/tsl`, and node materials only compile on `WebGPURenderer`.
 *
 *  - taper    each instance narrows by its `taper` attribute, before the instance matrix
 *  - ridges   noise stretched along the stem axis, in plant space, so a ridge is the same
 *             size on a trunk as on a bough; cracks between them are darker and rougher
 *  - age      green twig → bark by `girth`, the same ramp as the classic material
 *  - moss     on old wood, on the side the key light does not reach
 */
import { Color } from 'three'
import { MeshStandardNodeMaterial, type Node, type NodeBuilder } from 'three/webgpu'
import {
  Fn,
  abs,
  attribute,
  cross,
  dFdx,
  dFdy,
  faceDirection,
  fwidth,
  cos,
  float,
  mix,
  modelScale,
  mx_noise_float,
  normalLocal,
  normalView,
  normalWorldGeometry,
  positionGeometry,
  positionLocal,
  positionView,
  sin,
  smoothstep,
  uniform,
  uv,
  varying,
  vec3,
} from 'three/tsl'
import type { BarkMaterial } from '../barkMaterial'
import { SUN_DIRECTION } from '../leafMatrix'
import { STEM_PBR, WOOD_GIRTH, type PlantColors } from '../plantColors'

const MOSS = '#4f6b2a'

const taper = attribute<'float'>('taper', 'float')
const girth = attribute<'float'>('girth', 'float')

/** Height of a ridge over its crack, in twig radii. */
const RIDGE_DEPTH = 0.9

/**
 * View normal of the surface raised by `height` (scene units), from screen-space derivatives
 * (Mikkelsen's surface-gradient bump). three's own `bumpMap()` re-samples a *texture* at
 * shifted UVs, so it sees no slope at all in a procedural height.
 */
const bumpedNormal = (height: Node<'float'>) => {
  const dpdx = dFdx(positionView)
  const dpdy = dFdy(positionView)
  const r1 = cross(dpdy, normalView)
  const r2 = cross(normalView, dpdx)
  const det = dpdx.dot(r1).mul(faceDirection)
  const gradient = det.sign().mul(dFdx(height).mul(r1).add(dFdy(height).mul(r2)))
  return abs(det).mul(normalView).sub(gradient).normalize()
}

const narrow = Fn(() => {
  const k = mix(float(1), taper, positionGeometry.y)
  positionLocal.assign(vec3(positionLocal.x.mul(k), positionLocal.y, positionLocal.z.mul(k)))
  // a cone's side faces up its own slope; the caps (normal ±y) stay flat
  normalLocal.assign(vec3(normalLocal.x, normalLocal.y.add(taper.oneMinus().mul(abs(normalLocal.y).oneMinus())), normalLocal.z))
}, 'void')

class BarkNodeMaterial extends MeshStandardNodeMaterial {
  /**
   * `positionNode` runs after the instance matrix, too late for a taper, which is about the
   * cylinder's own axis. So the unit cylinder is narrowed here, and then instanced as usual.
   */
  setupPosition(builder: NodeBuilder) {
    narrow()
    return super.setupPosition(builder)
  }

  customProgramCacheKey(): string {
    return super.customProgramCacheKey() + ':plant-bark'
  }
}

/** `twigRadius` is the plant's, in plant units: it sizes the ridges. */
export function createBarkNodeMaterial(colors: PlantColors, twigRadius: number): BarkMaterial {
  const uStem = uniform(new Color(colors.stem))
  const uTwig = uniform(new Color(colors.twig))
  const uTwigRadius = uniform(twigRadius)

  const vGirth = varying(girth)
  const wood = smoothstep(WOOD_GIRTH[0], WOOD_GIRTH[1], vGirth)

  // a point on the branch in units of the twig radius: around the axis from the cylinder's
  // own u, along it from plant space, compressed so that noise there stretches into ridges
  const barkPoint = Fn(() => {
    const angle = uv().x.mul(Math.PI * 2)
    const along = positionLocal.y.div(uTwigRadius)
    return vec3(cos(angle).mul(vGirth), sin(angle).mul(vGirth), along.mul(0.16)).mul(0.35)
  })()

  // ridges finer than a pixel would only sparkle: flatten them out as they get there
  const resolved = smoothstep(0.3, 1.2, fwidth(barkPoint).length()).oneMinus()

  const ridges = Fn(() => {
    const p = barkPoint
    const wide = abs(mx_noise_float(p)).oneMinus()
    const fine = mx_noise_float(p.mul(3.1)).mul(0.25)
    return mix(float(0.6), wide.add(fine).clamp(0, 1), resolved)
  })()

  const mossy = Fn(() => {
    const shade = smoothstep(0.1, 0.8, normalWorldGeometry.dot(vec3(...SUN_DIRECTION)).negate())
    const patches = smoothstep(-0.15, 0.35, mx_noise_float(positionLocal.div(uTwigRadius).mul(0.12)))
    return shade.mul(patches).mul(smoothstep(4, 9, vGirth)).mul(0.75)
  })()

  const material = new BarkNodeMaterial()
  material.name = 'bark'
  // mirrored for anything that reads the plain properties
  material.color.set(colors.stem)
  material.roughness = STEM_PBR.roughness
  material.metalness = STEM_PBR.metalness

  const bark = uStem.mul(mix(float(0.45), float(1.15), ridges))
  material.colorNode = mix(mix(uTwig, bark, wood), uniform(new Color(MOSS)), mossy)
  material.roughnessNode = mix(float(0.65), mix(float(1), float(0.8), ridges), wood)
  material.normalNode = bumpedNormal(ridges.mul(wood).mul(uTwigRadius).mul(modelScale.x).mul(RIDGE_DEPTH))

  return {
    material,
    update(c) {
      uStem.value.set(c.stem)
      uTwig.value.set(c.twig)
      material.color.set(c.stem)
    },
    dispose: () => material.dispose(),
  }
}
