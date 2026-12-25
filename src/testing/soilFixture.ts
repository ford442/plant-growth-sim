/**
 * One fixed soil problem for comparing kernels: used by the conformance test (js ↔ wasm, in node)
 * and by `bench/soil.html` (all three backends, in a browser).
 */
import {
  createRoots,
  gridCells,
  type SoilFields,
  type SoilGrid,
  type SoilStepParams,
} from '../simulation/ecosystem/soilKernel'

/** Stony, unevenly wet soil: every branch of the kernel is taken somewhere in it. */
export function fixtureFields(grid: SoilGrid, seed = 42): SoilFields {
  let s = seed >>> 0
  const next = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
  const n = gridCells(grid)
  const f: SoilFields = {
    water: new Float32Array(n),
    solute: new Float32Array(n),
    pore: new Float32Array(n),
    uptake: new Float32Array(n),
  }
  for (let i = 0; i < n; i++) {
    f.pore[i] = 0.7 + 0.3 * next()
    f.water[i] = f.pore[i] * (0.1 + 0.85 * next())
    f.solute[i] = 3 * next()
  }
  return f
}

/** `plants` overlapping root systems, each pulling differently. `rain` in pore fractions a day. */
export function fixtureParams(grid: SoilGrid, plants: number, rain = 0.4): SoilStepParams {
  const { nx, nz, nk } = grid
  const roots = createRoots(grid)
  roots.count = plants
  for (let p = 0; p < plants; p++) {
    const x0 = (p * 7) % Math.max(1, nx - 12) & ~3
    const z0 = (p * 11) % Math.max(1, nz - 8)
    const x1 = Math.min(nx, x0 + 20)
    const z1 = Math.min(nz, z0 + 19)
    roots.box.set([x0, x1, z0, z1, Math.min(nk, 6 + (p % 24))], p * 5)
    for (let i = 0; i < nx; i++) roots.x[p * nx + i] = Math.exp(-(((i - (x0 + x1) / 2) / 6) ** 2))
    for (let i = 0; i < nz; i++) roots.z[p * nz + i] = Math.exp(-(((i - (z0 + z1) / 2) / 6) ** 2))
    for (let i = 0; i < nk; i++) roots.k[p * nk + i] = Math.exp((-i * 3) / nk)
    roots.pull[p] = 0.3 + 0.7 * ((p * 0.37) % 1)
  }
  return {
    rain,
    evaporation: 0.1,
    conductivity: 2.4,
    fieldCapacity: 0.55,
    wilt: 0.16,
    waterLateral: 0.4,
    waterVertical: 1.4,
    soluteLateral: 0.14,
    soluteVertical: 0.5,
    rootUptake: 0.12,
    selectivity: 0.25,
    exchange: 7.7,
    equilibrium: 1,
    weathering: Float32Array.from({ length: nk }, (_, k) => 0.002 + (0.01 * k) / nk),
    roots,
  }
}

/** Largest difference between two arrays, relative to the largest value in the first. */
export function worstError(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let worst = 0
  let scale = 0
  for (let i = 0; i < a.length; i++) {
    worst = Math.max(worst, Math.abs(a[i] - b[i]))
    scale = Math.max(scale, Math.abs(a[i]))
    if (!Number.isFinite(b[i])) return Infinity
  }
  return scale > 0 ? worst / scale : worst
}
