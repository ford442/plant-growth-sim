/**
 * Nodules, rhizoliths and root-channel geodes: nucleation on roots, growth with
 * the gems' BCF law, dissolution. The list is shared with the previous state
 * until something in it changes.
 */

import { growthLaw as crystalGrowthLaw, rand as crystalRand } from '../CrystalGrowth'
import * as grid from './grid'
import type { SoilMineral } from './profiles'
import * as buffers from './scratch'
import * as solution from './solution'
import type { SoilNodule } from './state'
import type { SoilWork } from './work'

// Bound to locals: under a module transform that reads imports as live properties (Vite's, which the
// tests and benchmarks run on) an import used inside a per-cell loop costs a property read each time.
// Named imports here, not a namespace to destructure: Rolldown keeps every export of a destructured
// namespace, which put the whole crystal model and the gem presets into the sim worker.
const growthLaw = crystalGrowthLaw
const rand = crystalRand
const { cellIndex, SOIL_COLS } = grid
const { conc, MINERALS } = solution
const { scratch } = buffers

const NODULE_MM3_PER_UNIT = 9000 // nodule volume per unit of solute
const NUCLEATION_S = 1.03 // below this no new nodules
export const MAX_NODULES = 40
/** What a nodule nucleates at, mm. */
export const NODULE_SEED_RADIUS = 1.5
export const MAX_NODULE_RADIUS = 48 // mm

function ownList(w: SoilWork): void {
  if (!w.ownsNodules) {
    w.nodules = w.nodules.slice()
    w.ownsNodules = true
  }
}

/** Which nodule sits in each cell, into `scratch.nodule`. */
export function indexNodules(w: SoilWork): void {
  const { nodule } = scratch
  const { nodules } = w
  nodule.fill(-1)
  for (let k = 0; k < nodules.length; k++) nodule[cellIndex(nodules[k].col, nodules[k].row)] = k
}

/** Drops the nodules that have dissolved away. */
export function pruneNodules(w: SoilWork): void {
  if (w.nodules.some((n) => n.radius <= 0.5)) {
    ownList(w)
    w.nodules = w.nodules.filter((n) => n.radius > 0.5)
    indexNodules(w)
  }
}

/**
 * Growth / dissolution of the nodule in cell `i` if it is of this mineral, or a
 * chance to nucleate one if the cell has none. `amount` is that mineral's field.
 */
export function stepNodule(
  w: SoilWork,
  i: number,
  row: number,
  mineral: SoilMineral,
  amount: Float64Array,
  water: number,
  ceq: number,
  rootDensity: number,
  weathering: number,
  dt: number,
  bornAt: number,
): void {
  const { nodule } = scratch
  const md = MINERALS[mineral]
  const k = nodule[i]
  const n = k >= 0 ? w.nodules[k] : undefined
  const S2 = conc(amount[i], water) / ceq
  if (n && n.mineral === mineral) {
    const sigma = S2 - 1
    let dr = md.growth * weathering * growthLaw(sigma, md.sigmaCrit) * dt
    if (sigma < 0) dr *= 0.35 // dissolution only works at the outer rind
    const r0 = n.radius
    let r1 = Math.min(MAX_NODULE_RADIUS, Math.max(0, r0 + dr))
    const dV = (4 / 3) * Math.PI * (r1 ** 3 - r0 ** 3) // mm³
    let dAmount = dV / NODULE_MM3_PER_UNIT
    if (dAmount > 0) {
      const avail = Math.max(0, amount[i] - ceq * water)
      if (dAmount > avail) {
        dAmount = avail
        r1 = Math.cbrt(r0 ** 3 + (dAmount * NODULE_MM3_PER_UNIT * 3) / (4 * Math.PI))
      }
    }
    amount[i] = Math.max(0, amount[i] - dAmount)
    if (r1 !== r0) {
      ownList(w)
      w.nodules[k] = { ...n, radius: r1 }
    }
  } else if (!n && row > 0 && S2 > NUCLEATION_S && w.nodules.length < MAX_NODULES) {
    // (the surface row only crusts: nodules need a little burial)
    let u: number
    ;[u, w.rng] = rand(w.rng)
    // J ≤ j0 · (1 + template · R) because exp(−B / ln²S) ≤ 1, so almost every draw is
    // rejected without paying for the log and the exp
    const ceilingJ = md.j0 * (1 + md.rootTemplate * rootDensity)
    let nucleate = false
    if (u < ceilingJ * dt) {
      const ln = Math.log(S2)
      nucleate = u < ceilingJ * Math.exp(-md.barrier / (ln * ln)) * dt
    }
    if (nucleate) {
      let jx: number, jz: number
      ;[jx, w.rng] = rand(w.rng)
      ;[jz, w.rng] = rand(w.rng)
      const nod: SoilNodule = {
        id: w.nextId++,
        col: i % SOIL_COLS,
        row,
        mineral,
        radius: NODULE_SEED_RADIUS,
        bornAt,
        rooted: rootDensity > 0.15,
        jx: jx - 0.5,
        jz: jz - 0.5,
      }
      ownList(w)
      nodule[i] = w.nodules.length
      w.nodules.push(nod)
      amount[i] = Math.max(0, amount[i] - ((4 / 3) * Math.PI * NODULE_SEED_RADIUS ** 3) / NODULE_MM3_PER_UNIT)
    }
  }
}

export function noduleLabel(n: Pick<SoilNodule, 'mineral' | 'rooted' | 'radius'>): string {
  if (n.mineral === 'silica') return n.rooted && n.radius > 10 ? 'Root-channel geode' : 'Chert nodule'
  return n.rooted ? 'Rhizolith' : 'Calcite nodule'
}
