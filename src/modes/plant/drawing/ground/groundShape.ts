/** The surface of the ground: its height, what grows where, and the sheet of vertices it is drawn with (pure). */
import { smoothstep } from '../../../../simulation/color'
import { hash01 } from '../../../../simulation/LSystem'
import { RELIEF } from '../soilLook'

/** Full strength to here from the middle, and gone at the second: the edge fades into the sky. */
export const FADE: readonly [from: number, to: number] = [6.5, 10.5]

export interface Spot {
  readonly x: number
  readonly z: number
}

/** Smooth noise, 0–1, one draw per corner of a unit lattice. */
export function noise(x: number, z: number, salt: number): number {
  const i = Math.floor(x)
  const j = Math.floor(z)
  const u = smoothstep(0, 1, x - i)
  const v = smoothstep(0, 1, z - j)
  const at = (a: number, b: number) => hash01((Math.imul(i + a, 73856093) ^ Math.imul(j + b, 19349663) ^ Math.imul(salt, 83492791)) | 0)
  const low = at(0, 0) + (at(1, 0) - at(0, 0)) * u
  const high = at(0, 1) + (at(1, 1) - at(0, 1)) * u
  return low + (high - low) * v
}

/** Distance to the nearest of `plants`. */
export function clearance(x: number, z: number, plants: readonly Spot[]): number {
  let best = Infinity
  for (const p of plants) best = Math.min(best, Math.hypot(x - p.x, z - p.z))
  return best
}

/** Height of the surface, −{@link RELIEF} to 0: level round a stem, or it would hang in the air. */
export function groundHeight(x: number, z: number, clear: number): number {
  const bumps = 0.65 * noise(x / 0.9, z / 0.9, 1) + 0.35 * noise(x / 0.3, z / 0.3, 2)
  return -RELIEF * bumps * smoothstep(0.1, 0.7, clear)
}

/** How much of the ground at a place green things cover, 0–1, before the soil has its say: patches, and a bed kept clear round each plant. */
export function greenery(x: number, z: number, clear: number): number {
  const patches = smoothstep(0.35, 0.65, 0.7 * noise(x / 2.3, z / 2.3, 3) + 0.3 * noise(x / 0.7, z / 0.7, 4))
  return patches * smoothstep(0.45, 1.3, clear)
}

/** A rectangle of ground to draw, in scene units; `fades` into nothing away from the middle. */
export interface Plot {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  fades: boolean
}

export interface Sheet {
  positions: Float32Array
  normals: Float32Array
  /** World metres: the texture's repeat makes them texture units. */
  uvs: Float32Array
  /** RGBA, linear: a tint on the texture, and how much of the surface is there. */
  colors: Float32Array
  indices: Uint32Array
}

/** Side of a square of the sheet, metres, and of one where the relief is not worth its triangles. */
export const STEP = 0.2
export const COARSE_STEP = 0.6
/** How far the rim of a plot that does not fade hangs down, to meet the faces under it. */
const SKIRT = 1.2 * RELIEF
/** Tint of the soil under grass and moss, against bare soil's 1: what stands for them where none are drawn. */
const TURF: readonly [number, number, number] = [0.5, 0.78, 0.34]

/**
 * The sheet over `plot`. `origin` is where the scene's middle is in the bed: the ground belongs to
 * the bed, so the close view of a plant shows the patch it stands on in the wide one.
 */
export function buildSheet(plot: Plot, origin: Spot, plants: readonly Spot[], cover: number, step = STEP): Sheet {
  const nx = Math.max(1, Math.round((plot.maxX - plot.minX) / step))
  const nz = Math.max(1, Math.round((plot.maxZ - plot.minZ) / step))
  const dx = (plot.maxX - plot.minX) / nx
  const dz = (plot.maxZ - plot.minZ) / nz
  const top = (nx + 1) * (nz + 1)
  const rim = plot.fades ? 0 : 2 * (nx + nz)
  const positions = new Float32Array((top + 4 * rim) * 3)
  const normals = new Float32Array(positions.length)
  const uvs = new Float32Array((top + 4 * rim) * 2)
  const colors = new Float32Array((top + 4 * rim) * 4)
  const indices: number[] = []
  const heightAt = (x: number, z: number) => groundHeight(x + origin.x, z + origin.z, clearance(x + origin.x, z + origin.z, plants))

  for (let j = 0, v = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++, v++) {
      const x = plot.minX + i * dx
      const z = plot.minZ + j * dz
      const clear = clearance(x + origin.x, z + origin.z, plants)
      positions.set([x, groundHeight(x + origin.x, z + origin.z, clear), z], v * 3)
      uvs.set([x + origin.x, -(z + origin.z)], v * 2)
      // slopes from the surface itself, so a neighbour that is not drawn does not matter
      const e = 0.5 * step
      const sx = (heightAt(x - e, z) - heightAt(x + e, z)) / (2 * e)
      const sz = (heightAt(x, z - e) - heightAt(x, z + e)) / (2 * e)
      const l = Math.hypot(sx, 1, sz)
      normals.set([sx / l, 1 / l, sz / l], v * 3)
      // broad light and dark patches, so the texture's repeat does not show
      const tone = 0.78 + 0.44 * noise((x + origin.x) / 1.7, (z + origin.z) / 1.7, 5)
      const turf = cover * greenery(x + origin.x, z + origin.z, clear)
      const alpha = plot.fades ? 1 - smoothstep(FADE[0], FADE[1], Math.hypot(x, z)) : 1
      colors.set([tone * (1 + (TURF[0] - 1) * turf), tone * (1 + (TURF[1] - 1) * turf), tone * (1 + (TURF[2] - 1) * turf), alpha], v * 4)
    }
  }
  const seen = (v: number) => colors[v * 4 + 3] > 0
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i
      const [b, c, d] = [a + 1, a + nx + 1, a + nx + 2]
      if (seen(a) || seen(b) || seen(c) || seen(d)) indices.push(a, c, b, b, c, d)
    }
  }
  if (rim > 0) {
    // once round the edge: each of its squares hangs a strip from its two corners
    let v = top
    const strip = (a: number, b: number, outX: number, outZ: number) => {
      for (const [k, from] of [a, b].entries()) {
        for (const drop of [0, SKIRT]) {
          const at = v + k * 2 + (drop ? 1 : 0)
          positions.set([positions[from * 3], positions[from * 3 + 1] - drop, positions[from * 3 + 2]], at * 3)
          normals.set([outX, 0, outZ], at * 3)
          uvs.set([uvs[from * 2] - outX * drop, uvs[from * 2 + 1] + outZ * drop], at * 2)
          colors.set(colors.subarray(from * 4, from * 4 + 4), at * 4)
        }
      }
      indices.push(v, v + 1, v + 2, v + 2, v + 1, v + 3)
      v += 4
    }
    const at = (i: number, j: number) => j * (nx + 1) + i
    for (let i = 0; i < nx; i++) {
      strip(at(i, nz), at(i + 1, nz), 0, 1)
      strip(at(i + 1, 0), at(i, 0), 0, -1)
    }
    for (let j = 0; j < nz; j++) {
      strip(at(nx, j + 1), at(nx, j), 1, 0)
      strip(at(0, j), at(0, j + 1), -1, 0)
    }
  }
  return { positions, normals, uvs, colors, indices: Uint32Array.from(indices) }
}
