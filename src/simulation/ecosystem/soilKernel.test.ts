import { describe, expect, it } from 'vitest'
import { fixtureFields, fixtureParams, worstError } from '../../testing/soilFixture'
import { createJsKernel } from './kernels/js'
import { loadWasmKernel, wasmKernelBuilt } from './kernels/wasm'
import {
  createRoots,
  GARDEN_GRID,
  gridCells,
  MAX_SOIL_PLANTS,
  MAX_SOIL_STEP,
  type SoilFields,
  type SoilGrid,
  type SoilStepParams,
} from './soilKernel'

const SMALL: SoilGrid = { nx: 16, nz: 16, nk: 8 }
const sum = (a: ArrayLike<number>) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += a[i]
  return s
}

/** One plant with an even root box of `half` cells round (x, z), `layers` deep. */
function block(grid: SoilGrid, plants: { x: number; z: number; half: number; layers: number; density?: number; pull?: number }[]) {
  const roots = createRoots(grid)
  roots.count = plants.length
  plants.forEach((p, i) => {
    roots.box.set([Math.max(0, p.x - p.half) & ~3, Math.min(grid.nx, (p.x + p.half + 3) & ~3), Math.max(0, p.z - p.half), Math.min(grid.nz, p.z + p.half), p.layers], i * 5)
    for (let x = 0; x < grid.nx; x++) roots.x[i * grid.nx + x] = Math.abs(x + 0.5 - p.x) < p.half ? 1 : 0
    for (let z = 0; z < grid.nz; z++) roots.z[i * grid.nz + z] = Math.abs(z + 0.5 - p.z) < p.half ? 1 : 0
    for (let k = 0; k < grid.nk; k++) roots.k[i * grid.nk + k] = k < p.layers ? (p.density ?? 1) : 0
    roots.pull[i] = p.pull ?? 1
  })
  return roots
}

const still = (grid: SoilGrid): SoilStepParams => ({
  ...fixtureParams(grid, 0, 0),
  evaporation: 0,
  conductivity: 0,
  weathering: new Float32Array(grid.nk),
})

const even = (grid: SoilGrid, water = 0.5): SoilFields => ({
  water: new Float32Array(gridCells(grid)).fill(water),
  solute: new Float32Array(gridCells(grid)).fill(1),
  pore: new Float32Array(gridCells(grid)).fill(1),
  uptake: new Float32Array(gridCells(grid)),
})

describe('soil kernel (js, the reference)', () => {
  const kernel = createJsKernel(SMALL)

  it('accounts for every drop', () => {
    const f = fixtureFields(SMALL)
    const p = fixtureParams(SMALL, 5, 1.2)
    let balance = 0
    const before = sum(f.water)
    for (let i = 0; i < 40; i++) {
      const t = kernel.step(f, p, 1 / 8)
      balance += p.rain * (1 / 8) * SMALL.nx * SMALL.nz - t.runoff - t.evaporated - t.drained - sum(t.uptake)
      expect(sum(f.uptake)).toBeCloseTo(sum(t.uptake), 3)
    }
    expect(sum(f.water) - before).toBeCloseTo(balance, 1)
    expect(Math.abs(sum(f.water) - before - balance) / before).toBeLessThan(1e-4)
  })

  it('evens out water and solute without making or losing any', () => {
    const f = fixtureFields(SMALL)
    const spread = (a: Float32Array) => Math.max(...a) - Math.min(...a)
    const [water, solute] = [sum(f.water), sum(f.solute)]
    const sat = () => f.water.map((w, i) => w / f.pore[i])
    const wide = spread(sat())
    for (let i = 0; i < 200; i++) kernel.step(f, still(SMALL), 1 / 8)
    expect(sum(f.water)).toBeCloseTo(water, 1)
    expect(sum(f.solute) / solute).toBeCloseTo(1, 4)
    expect(spread(sat())).toBeLessThan(wide / 4)
  })

  it('stays within the pores and finite at the longest step, in a flood and in a drought', () => {
    for (const rain of [0, 5]) {
      const f = fixtureFields(SMALL)
      const p = { ...fixtureParams(SMALL, 8, rain), rootUptake: 3, evaporation: 4 }
      for (let i = 0; i < 300; i++) kernel.step(f, p, MAX_SOIL_STEP)
      f.water.forEach((w, i) => {
        expect(w).toBeGreaterThanOrEqual(0)
        expect(w).toBeLessThanOrEqual(f.pore[i] * 1.0001)
      })
      expect(f.solute.every((s) => s >= 0 && Number.isFinite(s))).toBe(true)
    }
    expect(() => kernel.step(fixtureFields(SMALL), still(SMALL), 1)).toThrow(RangeError)
  })

  it('two plants on one spot share its water; out of each other’s reach they do not', () => {
    const drink = (plants: Parameters<typeof block>[1]) => {
      const f = even(SMALL, 0.3)
      const p = { ...still(SMALL), rootUptake: 0.6, waterLateral: 0, waterVertical: 0 }
      p.roots = block(SMALL, plants)
      const got = new Array(plants.length).fill(0)
      for (let i = 0; i < 80; i++) kernel.step(f, p, 1 / 8).uptake.forEach((u, j) => void (j < plants.length && (got[j] += u)))
      return got
    }
    const here = { x: 6, z: 6, half: 2, layers: 4 }
    const [alone] = drink([here])
    const [a, b] = drink([here, here])
    expect(a).toBeCloseTo(b, 4)
    expect(a + b).toBeLessThan(alone * 1.05)
    expect(a).toBeLessThan(alone * 0.55)
    // the one with the denser roots takes the larger share
    const [thick, thin] = drink([{ ...here, density: 1.5 }, { ...here, density: 0.5 }])
    expect(thick / thin).toBeGreaterThan(2.9)
    const [c, d] = drink([here, { ...here, x: 12, z: 12 }])
    expect(c).toBeCloseTo(alone, 4)
    expect(d).toBeCloseTo(alone, 4)
  })

  it('a thirsty neighbour draws water sideways out of the soil beside it', () => {
    const f = even(SMALL, 0.6)
    const p = { ...still(SMALL), rootUptake: 0.5 }
    p.roots = block(SMALL, [{ x: 4, z: 8, half: 3, layers: 8 }])
    for (let i = 0; i < 200; i++) kernel.step(f, p, 1 / 8)
    const at = (x: number) => f.water[(4 * SMALL.nz + 8) * SMALL.nx + x]
    expect(at(4)).toBeLessThan(at(8))
    expect(at(8)).toBeLessThan(at(15))
    expect(at(15)).toBeLessThan(0.6) // nothing drinks there
  })
})

describe.skipIf(!wasmKernelBuilt())('soil kernel (wasm)', () => {
  it.each([
    ['small', SMALL, 5],
    ['the bed', GARDEN_GRID, 6],
    ['the bed, full', GARDEN_GRID, MAX_SOIL_PLANTS],
  ] as const)('is bit-identical to js: %s', async (_name, grid, plants) => {
    const js = createJsKernel(grid)
    const wasm = (await loadWasmKernel(grid))!
    expect(wasm).not.toBeNull()
    const a = fixtureFields(grid)
    const copied = fixtureFields(grid)
    const inPlace = wasm.adopt(fixtureFields(grid))
    for (let i = 0; i < 12; i++) {
      const p = fixtureParams(grid, plants, i % 4 === 0 ? 2 : 0)
      expect(wasm.step(inPlace, p, 1 / 8)).toEqual(js.step(a, p, 1 / 8))
    }
    for (const k of ['water', 'solute', 'uptake'] as const) expect(worstError(a[k], inPlace[k])).toBe(0)
    // fields that live outside the heap go in and out by copy, and come to the same
    for (let i = 0; i < 12; i++) wasm.step(copied, fixtureParams(grid, plants, i % 4 === 0 ? 2 : 0), 1 / 8)
    for (const k of ['water', 'solute', 'uptake'] as const) expect(worstError(a[k], copied[k])).toBe(0)
  })

  it('earns its keep: at least 3× the js kernel at 131k cells', async () => {
    const js = createJsKernel(GARDEN_GRID)
    const wasm = (await loadWasmKernel(GARDEN_GRID))!
    const p = fixtureParams(GARDEN_GRID, 6)
    const best = (step: () => void) => {
      let ms = Infinity
      for (let i = 0; i < 12; i++) {
        const t = performance.now()
        step()
        ms = Math.min(ms, performance.now() - t)
      }
      return ms
    }
    const a = fixtureFields(GARDEN_GRID)
    const b = wasm.adopt(fixtureFields(GARDEN_GRID))
    const [msJs, msWasm] = [best(() => js.step(a, p, 1 / 8)), best(() => wasm.step(b, p, 1 / 8))]
    console.info(`soil step, 131k cells: js ${msJs.toFixed(2)} ms, wasm ${msWasm.toFixed(2)} ms (×${(msJs / msWasm).toFixed(1)})`)
    expect(msJs / msWasm).toBeGreaterThan(3)
    expect(msWasm).toBeLessThan(1000 / 30)
  })
})
