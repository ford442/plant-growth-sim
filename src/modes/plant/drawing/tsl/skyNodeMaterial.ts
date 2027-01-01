/**
 * TSL sky (docs/design/webgpu-tsl.md). LOAD ONLY VIA DYNAMIC `import()` (see `SunRig.tsx`).
 *
 * The same gradient and sun glow as the classic sky (`skyColor` in `rendering/sky.ts`), but per
 * pixel, with a sun disc by day and stars by night.
 */
import { BackSide, Color, Mesh, SRGBColorSpace, SphereGeometry, Vector3, type WebGLRenderer } from 'three'
import { MeshBasicNodeMaterial, PMREMGenerator, type WebGPURenderer } from 'three/webgpu'
import { Fn, float, floor, fract, hash, max, mix, positionLocal, smoothstep, uniform, vec3 } from 'three/tsl'
import type { EnvironmentFilter } from '../../../../rendering'
import { SKY_RADIUS, setUpSky, type Sky } from '../skyMaterial'

/** What bakes the sky into an environment map on this renderer (`SkyEnvironment`). */
export const nodeEnvironmentFilter = (renderer: WebGLRenderer): EnvironmentFilter => new PMREMGenerator(renderer as unknown as WebGPURenderer) as unknown as EnvironmentFilter

const EARTH = new Color('#0a120d')

export function createNodeSky(): Sky {
  const uZenith = uniform(new Color())
  const uHorizon = uniform(new Color())
  const uGlowColor = uniform(new Color())
  const uSun = uniform(new Vector3(0, 1, 0))
  const uGlow = uniform(0)
  const uNight = uniform(0)

  const material = new MeshBasicNodeMaterial()
  material.side = BackSide
  material.fog = false
  material.depthWrite = false
  material.depthTest = false
  material.toneMapped = false
  material.colorNode = Fn(() => {
    const d = positionLocal.normalize()
    const below = d.y.negate()
    const up = max(d.y, 0).pow(0.55)
    const down = smoothstep(0, 0.12, below).mul(0.45).add(smoothstep(0.1, 0.8, below).mul(0.4))
    const sky = mix(mix(uHorizon, uZenith, up), uniform(EARTH), down)
    const toSun = max(d.dot(uSun), 0)
    const above = smoothstep(0, 0.2, below).oneMinus()
    const halo = toSun.pow(8).mul(0.28).add(toSun.pow(120).mul(0.5)).mul(uGlow).mul(above)
    const disc = smoothstep(0.9994, 0.9997, toSun).mul(uGlow).mul(smoothstep(0, 0.02, d.y))
    // stars: a few cells of a fine grid on the sphere hold a point each
    const grid = d.mul(140)
    const cell = floor(grid)
    const seed = cell.x.mul(127.1).add(cell.y.mul(311.7)).add(cell.z.mul(74.7)).add(40000)
    const lit = smoothstep(0.985, 1, hash(seed))
    const point = smoothstep(0.35, 0.05, fract(grid).sub(vec3(0.5)).length())
    const stars = lit.mul(point).mul(uNight).mul(smoothstep(0, 0.25, d.y))
    return mix(mix(sky, uGlowColor, halo), vec3(1, 0.97, 0.9), disc).add(vec3(0.75, 0.82, 1).mul(stars).mul(float(0.8)))
  })()

  const geometry = new SphereGeometry(SKY_RADIUS, 32, 16)
  const mesh = new Mesh(geometry, material)
  setUpSky(mesh)
  return {
    mesh,
    update(light) {
      uZenith.value.setRGB(...light.zenith, SRGBColorSpace)
      uHorizon.value.setRGB(...light.horizon, SRGBColorSpace)
      uGlowColor.value.setRGB(...light.glowColor, SRGBColorSpace)
      uSun.value.set(...light.sun)
      uGlow.value = light.glow
      uNight.value = 1 - light.daylight
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
