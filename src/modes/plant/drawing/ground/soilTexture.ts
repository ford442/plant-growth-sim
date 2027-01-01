/** The soil's tiling colour and relief, painted in code (pure): crumbs, stones and bits of straw, by profile. */
import { lerpColor } from '../../../../simulation/color'
import { hash01 } from '../../../../simulation/LSystem'
import type { SoilProfileId } from '../../../../simulation/SoilField'
import { SOIL_LOOK } from '../soilLook'

/** Texels on a side, and the metres they cover. */
export const TEXTURE_SIZE = 512
export const TEXTURE_METRES = 1.6

export interface SoilTexture {
  /** sRGB, RGBA8. */
  color: Uint8Array<ArrayBuffer>
  /** Tangent-space normals, RGBA8. */
  normal: Uint8Array<ArrayBuffer>
}

const hexRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

/** Dead grass and leaf crumbs: the litter too small to be a leaf of its own. */
const STRAW = ['#b39a63', '#8a6a3c', '#5b4026', '#c2b283']

/** Draw `profile`'s soil. Everything wraps, so the picture tiles. */
export function paintSoil(profile: SoilProfileId, size = TEXTURE_SIZE): SoilTexture {
  const look = SOIL_LOOK[profile]
  const scale = size / 512
  const wrap = size - 1 // (a power of two)
  const height = new Float32Array(size * size)
  const color = new Uint8Array(size * size * 4)
  const dark = hexRgb(lerpColor(look.top, '#1c130c', 0.55))
  for (let i = 0; i < size * size; i++) color.set([...dark, 255], i * 4)

  let draw = Math.imul(profile.length, 7919)
  const random = () => hash01(draw++)
  /** One grain: a dome `tall` texels high that hides what is lower, longer along `turn`. */
  const grain = (x: number, y: number, r: number, tall: number, rgb: readonly number[], long = 1, turn = 0) => {
    const reach = Math.ceil(r * long)
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    const [cx, cy] = [Math.floor(x), Math.floor(y)]
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const a = (dx * cos + dy * sin) / (r * long)
        const b = (dy * cos - dx * sin) / r
        const d = a * a + b * b
        if (d >= 1) continue
        const i = ((cy + dy) & wrap) * size + ((cx + dx) & wrap)
        const h = tall * Math.sqrt(1 - d)
        if (h <= height[i]) continue
        height[i] = h
        // darker down the sides, where the light does not reach
        const lit = 0.62 + 0.38 * Math.sqrt(1 - d)
        for (let k = 0; k < 3; k++) color[i * 4 + k] = rgb[k] * lit
      }
    }
  }

  // crumbs, each its own shade
  const shades = Array.from({ length: 16 }, (_, i) => hexRgb(lerpColor(lerpColor(look.top, '#2a1d12', 0.45), lerpColor(look.top, '#ffffff', 0.14), i / 15)))
  const crumbs = Math.round(17000 / look.grain)
  for (let i = 0; i < crumbs; i++) {
    // mostly fine, a clod here and there
    const r = (1.3 + 2.2 * random() + 5 * Math.pow(random(), 14)) * look.grain * scale
    grain(random() * size, random() * size, r, r * (0.4 + 0.5 * random()), shades[Math.floor(random() * 16)], 1 + 0.4 * random(), random() * Math.PI)
  }
  // a dusting over all of it, or every clod is a polished pebble
  for (let i = 0; i < size * size; i++) {
    const speck = random() - 0.5
    height[i] += 1.3 * speck * scale
    for (let k = 0; k < 3; k++) color[i * 4 + k] = Math.min(255, color[i * 4 + k] * (1 + 0.4 * speck))
  }
  const stone = hexRgb(look.stone)
  // (a stone covers about π·6² of the 512² texels)
  const stones = Math.round((look.stones * 512 * 512) / 113)
  for (let i = 0; i < stones; i++) {
    const r = (2.5 + 11 * Math.pow(random(), 3)) * scale
    const shade = 0.8 + 0.3 * random()
    grain(random() * size, random() * size, r, 4 * scale + r * 0.7, stone.map((c) => Math.min(255, c * shade)), 1 + 0.6 * random(), random() * Math.PI)
  }
  for (let i = 0; i < 260; i++) {
    const rgb = hexRgb(STRAW[Math.floor(random() * STRAW.length)])
    grain(random() * size, random() * size, (0.8 + 0.6 * random()) * scale, (5 + 6 * random()) * scale, rgb, 5 + 12 * random(), random() * Math.PI)
  }

  const normal = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (dx: number, dy: number) => height[((y + dy) & wrap) * size + ((x + dx) & wrap)]
      const nx = (at(-1, 0) - at(1, 0)) * 0.42
      const ny = (at(0, -1) - at(0, 1)) * 0.42
      const l = Math.hypot(nx, ny, 1)
      normal.set([(nx / l) * 127.5 + 127.5, (ny / l) * 127.5 + 127.5, (1 / l) * 127.5 + 127.5, 255], (y * size + x) * 4)
    }
  }
  return { color, normal }
}
