import * as THREE from 'three'
import type { SpeciesId } from '../../../simulation/species'
import { hash01 } from '../../../simulation/LSystem'
import { HEX } from '../cellular/palette'
import { LEAF_ANATOMY, PATCH_RADIUS } from './anatomy'

/** Mean width of a pavement cell, µm. */
const CELL = 30

/** Half thickness of the wall between two cells, µm, and over how much it fades into them. */
const WALL = 0.55
const SOFT = 0.7

/**
 * The skin of a leaf's underside: pavement cells that lock into each other like a jigsaw, or run in
 * files along a grass blade. A pavement cell is whatever lies nearest to its centre once the plane
 * has been bent by a few waves, which is what gives the outlines their lobes.
 */
export function paintEpidermis(ctx: CanvasRenderingContext2D, size: number, species: SpeciesId): void {
  const { grass } = LEAF_ANATOMY[species]
  const image = ctx.createImageData(size, size)
  const skin = new THREE.Color(HEX.leafSkin)
  const wall = new THREE.Color(HEX.leafSkinWall)
  const px = (2 * PATCH_RADIUS) / size
  const seed = species.charCodeAt(0) * 131
  const at = (i: number, j: number, k: number) => hash01(seed + i * 7919 + j * 104729 + k * 31)
  const cellAt = grass ? fileCell : pavementCell

  for (let py = 0; py < size; py++) {
    for (let qx = 0; qx < size; qx++) {
      cellAt((qx + 0.5) * px - PATCH_RADIUS, (py + 0.5) * px - PATCH_RADIUS, at, cell)
      const inside = Math.min(1, Math.max(0, (cell.edge - WALL) / SOFT))
      const shade = 0.86 + 0.14 * cell.tone
      const o = (py * size + qx) * 4
      image.data[o] = 255 * lit(wall.r + (skin.r * shade - wall.r) * inside)
      image.data[o + 1] = 255 * lit(wall.g + (skin.g * shade - wall.g) * inside)
      image.data[o + 2] = 255 * lit(wall.b + (skin.b * shade - wall.b) * inside)
      image.data[o + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
}

type Draw = (i: number, j: number, k: number) => number

/** The cell under a point: its shade, and how far the point is from its wall, µm. */
const cell = { tone: 0, edge: 0 }

/** Long cells end to end in files, 12 µm wide. */
function fileCell(x: number, y: number, at: Draw, out: typeof cell): void {
  const [wide, long] = [CELL * 0.4, CELL * 2.6]
  const u = (x + 0.5 * Math.sin(y * 0.5)) / wide + 0.5
  const i = Math.floor(u)
  const v = y / long + at(i, 0, 1)
  const j = Math.floor(v)
  out.tone = at(i, j, 2)
  out.edge = Math.min((u - i) * wide, (i + 1 - u) * wide, (v - j) * long, (j + 1 - v) * long)
}

function pavementCell(x0: number, y0: number, at: Draw, out: typeof cell): void {
  const x = (x0 + 3.6 * Math.sin(y0 * 0.52) + 2 * Math.sin(y0 * 0.31 + x0 * 0.2)) / CELL
  const y = (y0 + 3.6 * Math.sin(x0 * 0.49 + 1) + 2 * Math.sin(x0 * 0.27 - y0 * 0.24)) / CELL
  const ci = Math.floor(x)
  const cj = Math.floor(y)
  const dx = (i: number, j: number) => i + 0.5 + (at(i, j, 0) - 0.5) * 0.6 - x
  const dy = (i: number, j: number) => j + 0.5 + (at(i, j, 1) - 0.5) * 0.6 - y
  let [bi, bj, near] = [0, 0, Infinity]
  for (let i = ci - 1; i <= ci + 1; i++) {
    for (let j = cj - 1; j <= cj + 1; j++) {
      const d = Math.hypot(dx(i, j), dy(i, j))
      if (d < near) [bi, bj, near] = [i, j, d]
    }
  }
  // to the line half way to each neighbour, not to the neighbour: walls of one thickness
  const [nx, ny] = [dx(bi, bj), dy(bi, bj)]
  let edge = Infinity
  for (let i = bi - 2; i <= bi + 2; i++) {
    for (let j = bj - 2; j <= bj + 2; j++) {
      if (i === bi && j === bj) continue
      const [mx, my] = [dx(i, j), dy(i, j)]
      edge = Math.min(edge, ((nx + mx) / 2) * ((mx - nx) / Math.hypot(mx - nx, my - ny)) + ((ny + my) / 2) * ((my - ny) / Math.hypot(mx - nx, my - ny)))
    }
  }
  out.tone = at(bi, bj, 2)
  out.edge = edge * CELL
}

/** Linear light to the sRGB a canvas holds. */
const lit = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055)
