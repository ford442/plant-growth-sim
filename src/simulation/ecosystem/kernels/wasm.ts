/**
 * The WASM SIMD soil kernel's host side (`native/soil/soil_kernel.cpp`, built by
 * `npm run build:wasm`).
 *
 * The compiled module is not in the repository. `import.meta.glob` makes it an optional lazy
 * chunk: where it was built (CI, a deploy) {@link loadWasmKernel} instantiates it, and where it
 * was not (a fresh checkout without Emscripten) the glob is empty and the caller keeps `js`.
 *
 * The kernel steps the volume **in place on the WASM heap**. {@link WasmSoilKernel.adopt} moves
 * a volume's fields there, after which a step copies nothing but the root profiles; fields that
 * live elsewhere are copied in and out, so any caller gets the right answer.
 */
import {
  compileStep,
  constantCount,
  createTotals,
  MAX_SOIL_PLANTS,
  soakLayers,
  type SoilFields,
  type SoilGrid,
  type SoilKernel,
} from '../soilKernel'

interface SoilModule {
  HEAPF32: Float32Array
  HEAP32: Int32Array
  HEAPF64: Float64Array
  _soil_water(): number
  _soil_solute(): number
  _soil_pore(): number
  _soil_uptake(): number
  _soil_constants(): number
  _soil_root_x(): number
  _soil_root_z(): number
  _soil_root_k(): number
  _soil_root_box(): number
  _soil_root_pull(): number
  _soil_totals(): number
  _soil_max(axis: number): number
  _soil_step(nx: number, nz: number, nk: number, soak: number, plants: number): void
}

const BUILT = import.meta.glob<{ default: () => Promise<SoilModule> }>('./generated/soil_kernel.mjs')

/** Was the module compiled into this build? */
export const wasmKernelBuilt = (): boolean => Object.keys(BUILT).length > 0

export interface WasmSoilKernel extends SoilKernel {
  readonly id: 'wasm'
  /**
   * The same fields, on the heap: steps then run in place. One volume at a time — adopting
   * another overwrites it, so only the session that owns the kernel may do this.
   */
  adopt(fields: SoilFields): SoilFields
}

/**
 * Instantiate the kernel for `grid`, or null where it cannot run: not built, no WebAssembly SIMD,
 * or a grid larger than its static arrays.
 */
export async function loadWasmKernel(grid: SoilGrid): Promise<WasmSoilKernel | null> {
  const load = Object.values(BUILT)[0]
  if (!load || typeof WebAssembly === 'undefined') return null
  let m: SoilModule
  try {
    m = await (await load()).default()
  } catch {
    return null // an engine without SIMD refuses to compile it
  }
  const { nx, nz, nk } = grid
  if (nx > m._soil_max(0) || nz > m._soil_max(1) || nk > m._soil_max(2) || MAX_SOIL_PLANTS > m._soil_max(3) || nx % 4 !== 0) return null

  const cells = nx * nz * nk
  const f32 = (ptr: number, n: number) => m.HEAPF32.subarray(ptr >> 2, (ptr >> 2) + n)
  const heap: SoilFields = {
    water: f32(m._soil_water(), cells),
    solute: f32(m._soil_solute(), cells),
    pore: f32(m._soil_pore(), cells),
    uptake: f32(m._soil_uptake(), cells),
  }
  const constants = f32(m._soil_constants(), constantCount(grid))
  const rootX = f32(m._soil_root_x(), MAX_SOIL_PLANTS * nx)
  const rootZ = f32(m._soil_root_z(), MAX_SOIL_PLANTS * nz)
  const rootK = f32(m._soil_root_k(), MAX_SOIL_PLANTS * nk)
  const pull = f32(m._soil_root_pull(), MAX_SOIL_PLANTS)
  const box = m.HEAP32.subarray(m._soil_root_box() >> 2, (m._soil_root_box() >> 2) + MAX_SOIL_PLANTS * 5)
  const totals = m.HEAPF64.subarray(m._soil_totals() >> 3, (m._soil_totals() >> 3) + MAX_SOIL_PLANTS * 3 + 3)

  return {
    id: 'wasm',
    grid,
    adopt(fields) {
      for (const k of ['water', 'solute', 'pore', 'uptake'] as const) if (fields[k] !== heap[k]) heap[k].set(fields[k])
      return heap
    },
    step(fields, params, days) {
      const { roots } = params
      compileStep(constants, grid, params, days)
      const { count } = roots
      rootX.set(roots.x.subarray(0, count * nx))
      rootZ.set(roots.z.subarray(0, count * nz))
      rootK.set(roots.k.subarray(0, count * nk))
      box.set(roots.box.subarray(0, count * 5))
      pull.set(roots.pull.subarray(0, count))

      const inPlace = fields.water.buffer === heap.water.buffer
      if (!inPlace) {
        heap.water.set(fields.water)
        heap.solute.set(fields.solute)
        heap.pore.set(fields.pore)
      }
      m._soil_step(nx, nz, nk, soakLayers(grid), count)
      if (!inPlace) {
        fields.water.set(heap.water)
        fields.solute.set(heap.solute)
        fields.uptake.set(heap.uptake)
      }

      const out = createTotals()
      out.uptake.set(totals.subarray(0, count))
      out.potential.set(totals.subarray(MAX_SOIL_PLANTS, MAX_SOIL_PLANTS + count))
      out.calcium.set(totals.subarray(2 * MAX_SOIL_PLANTS, 2 * MAX_SOIL_PLANTS + count))
      ;[out.runoff, out.evaporated, out.drained] = totals.subarray(3 * MAX_SOIL_PLANTS)
      return out
    },
  }
}
