/** Where grass and moss stand, and how much of them is worth drawing (pure). */
import { hash01 } from '../../../../simulation/LSystem'
import type { LodTier } from '../../../../rendering/lod/adaptiveLod'
import { FADE, clearance, greenery, groundHeight, noise, type Plot, type Spot } from './groundShape'

/** A tuft, or a cushion of moss. */
export interface Sprout {
  x: number
  y: number
  z: number
  turn: number
  size: number
  /** 0–1, for its shade. */
  tone: number
}

/** Tufts of grass and cushions of moss on a square metre that is all green. */
const DENSITY = { grass: 22, moss: 3 } as const
export type Kind = keyof typeof DENSITY

/** Sprouts on the bed's own lattice: the same ones come back whatever part of it is asked for. */
export function scatter(kind: Kind, plot: Plot, origin: Spot, plants: readonly Spot[], cover: number): Sprout[] {
  const cell = 1 / Math.sqrt(DENSITY[kind])
  const salt = kind === 'grass' ? 11 : 12
  const out: Sprout[] = []
  for (let j = Math.floor((plot.minZ + origin.z) / cell); j * cell < plot.maxZ + origin.z; j++) {
    for (let i = Math.floor((plot.minX + origin.x) / cell); i * cell < plot.maxX + origin.x; i++) {
      const draw = (k: number) => hash01((Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(salt * 8 + k, 83492791)) | 0)
      const bedX = (i + draw(0)) * cell
      const bedZ = (j + draw(1)) * cell
      const [x, z] = [bedX - origin.x, bedZ - origin.z]
      if (x < plot.minX || x > plot.maxX || z < plot.minZ || z > plot.maxZ) continue
      const clear = clearance(bedX, bedZ, plants)
      // moss keeps to the damp hollows between the grass
      const share = kind === 'grass' ? greenery(bedX, bedZ, clear) : greenery(bedX + 31, bedZ, clear) * (1.3 - noise(bedX / 0.9, bedZ / 0.9, 1))
      if (draw(2) >= share * cover) continue
      // thinner and smaller toward the edge that fades
      const edge = plot.fades ? Math.min(1, Math.max(0, (FADE[1] - Math.hypot(x, z)) / (FADE[1] - FADE[0]))) : 1
      if (draw(3) >= edge * edge) continue
      out.push({ x, z, y: groundHeight(bedX, bedZ, clear), turn: draw(4) * Math.PI * 2, size: (0.65 + 0.7 * draw(5)) * (0.5 + 0.5 * edge), tone: draw(6) })
    }
  }
  // in no order of place, so leaving some off the end thins them evenly
  return out
    .map((s, i) => ({ s, key: hash01(i ^ 0x5bd1e995) }))
    .sort((a, b) => a.key - b.key)
    .map(({ s }) => s)
}

/** Side of the squares the sprouts are culled by, metres. */
export const PATCH = 5.3

/** The same sprouts in squares of {@link PATCH}. */
export function patches(sprouts: readonly Sprout[]): Sprout[][] {
  const byPatch = new Map<string, Sprout[]>()
  for (const s of sprouts) {
    const key = `${Math.floor(s.x / PATCH)}:${Math.floor(s.z / PATCH)}`
    const patch = byPatch.get(key)
    if (patch) patch.push(s)
    else byPatch.set(key, [s])
  }
  return [...byPatch.values()]
}

/** Per LOD tier: the most of the sprouts that are drawn, and the pixels a tuft is tall when all of those are. */
const SPROUT_LOD: Record<LodTier, { share: number; fullPx: number }> = {
  low: { share: 0, fullPx: 1 },
  medium: { share: 0.5, fullPx: 16 },
  high: { share: 1, fullPx: 12 },
  ultra: { share: 1, fullPx: 6 },
}
/** Under this a tuft is noise: the sheet's own green stands for it. */
const LEAST_PX = 2.5

/** Share of a patch to draw when a tuft in it is `px` pixels tall, in eighths so a slow zoom does not rewrite it every frame. */
export function sproutShare(tier: LodTier, px: number): number {
  const { share, fullPx } = SPROUT_LOD[tier]
  if (share === 0 || px < LEAST_PX) return 0
  return (Math.ceil(8 * Math.min(1, px / fullPx)) / 8) * share
}
