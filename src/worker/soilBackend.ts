/**
 * Which kernel steps the shared soil of a session, and how the session's loop drives it.
 *
 * `webgpu` (a real adapter, and the user opted in to WebGPU) → `wasm` (built, and the engine has
 * SIMD) → `js`. A GPU is checked against `js` on the live soil before it is trusted, and a lost
 * one hands over to the CPU.
 */
import type { EcoGarden, SoilEngine } from '../simulation/ecosystem/ecosystem'
import { dueSoilStep, jsKernelFor, ownedEngine } from '../simulation/ecosystem/ecosystem'
import { createWebGpuKernel, WEBGPU_TOLERANCE } from '../simulation/ecosystem/kernels/webgpu'
import { loadWasmKernel } from '../simulation/ecosystem/kernels/wasm'
import {
  createRoots,
  GARDEN_GRID,
  gridCells,
  type AsyncSoilKernel,
  type SoilBackendId,
  type SoilGrid,
  type SoilTotals,
} from '../simulation/ecosystem/soilKernel'
import { SPECIES_ROOTS } from '../simulation/SoilField'
import { createVolume, porosityField, volumeParams, writeRoots, type VolumeFields } from '../simulation/ecosystem/volume'

/** `auto`: the fastest that works here. */
export type SoilChoice = SoilBackendId | 'auto'

export interface SoilBackend {
  readonly id: SoilBackendId
  /** For `stepSession`'s options. Owns the fields it steps (`ownedEngine`). */
  readonly engine: SoilEngine
  /** Await this before stepping a garden: an asynchronous backend runs the soil step it is due here. */
  before?(g: EcoGarden): Promise<void>
  /** Await this before reading a garden's fields: brings them up to date with the device. */
  sync?(g: EcoGarden): Promise<void>
  dispose?(): void
}

/** The CPU kernel for `grid`. */
export async function cpuBackend(choice: SoilChoice = 'auto', grid: SoilGrid = GARDEN_GRID): Promise<SoilBackend> {
  const kernel = (choice !== 'js' && (await loadWasmKernel(grid))) || jsKernelFor(grid)
  return { id: kernel.id, engine: ownedEngine(kernel) }
}

/** `gpu`: may a GPU be used when nobody named a backend? */
export async function createSoilBackend(choice: SoilChoice, gpu: boolean, grid: SoilGrid = GARDEN_GRID): Promise<SoilBackend> {
  if (choice === 'webgpu' || (choice === 'auto' && gpu)) {
    const kernel = await createWebGpuKernel(grid)
    if (kernel) {
      if (await agrees(kernel, grid)) return gpuBackend(kernel)
      kernel.dispose()
    }
  }
  return cpuBackend(choice, grid)
}

/** Steps a real volume a day on both and compares. A driver that gets it wrong must not grow the garden. */
async function agrees(kernel: AsyncSoilKernel, grid: SoilGrid): Promise<boolean> {
  try {
    const pore = porosityField(grid, 'loam', 1)
    const here = { ...createVolume(grid, 'loam', 1), pore }
    const there = { water: new Float32Array(gridCells(grid)), solute: new Float32Array(gridCells(grid)), uptake: new Float32Array(gridCells(grid)), pore }
    const roots = createRoots(grid)
    roots.count = 2
    writeRoots(roots, 0, grid, { root: SPECIES_ROOTS.oak, x: 0, z: 0, rootDepth: 1.2 })
    writeRoots(roots, 1, grid, { root: SPECIES_ROOTS.fern, x: 0.6, z: 0.4, rootDepth: 0.3 })
    roots.pull.fill(1, 0, 2)
    const params = volumeParams(grid, 'loam', { rain: 3, drying: 0.1, temperature: 18 }, 1 / 8, roots)
    kernel.upload(here)
    for (let i = 0; i < 4; i++) {
      jsKernelFor(grid).step(here, params, 1 / 8)
      await kernel.step(params, 1 / 8)
    }
    await kernel.download(there)
    return (['water', 'solute', 'uptake'] as const).every((k) => {
      let most = 0
      let off = 0
      for (let i = 0; i < here[k].length; i++) {
        most = Math.max(most, Math.abs(here[k][i]))
        off = Math.max(off, Math.abs(here[k][i] - there[k][i]))
      }
      return off <= WEBGPU_TOLERANCE * Math.max(most, 1e-6)
    })
  } catch {
    return false
  }
}

function gpuBackend(kernel: AsyncSoilKernel): SoilBackend {
  /** The volume whose newer copy is on the device, and that copy's totals for the step about to run. */
  let held: VolumeFields | null = null
  let pore: Float32Array = new Float32Array()
  let totals: SoilTotals | null = null
  let stale = false
  let cpu: SoilBackend | null = null

  const { grid } = kernel
  const fits = (g: SoilGrid) => g.nx === grid.nx && g.nz === grid.nz && g.nk === grid.nk

  /** The device is gone: go on from the last copy that was read back. */
  const giveUp = async () => {
    cpu = await cpuBackend('auto', grid)
    kernel.dispose()
  }

  return {
    get id() {
      return cpu ? cpu.id : 'webgpu'
    },
    engine: {
      get backend() {
        return cpu ? cpu.id : ('webgpu' as const)
      },
      step(g, fields, stones, params, days) {
        if (cpu || !totals || fields !== held) return (cpu?.engine ?? ownedEngine(jsKernelFor(g))).step(g, fields, stones, params, days)
        const out = { fields, totals }
        totals = null
        return out
      },
    },
    async before(g) {
      if (cpu || !fits(g.ecosystem.grid)) return
      const due = dueSoilStep(g)
      if (!due) return
      try {
        if (due.fields !== held) {
          held = due.fields
          pore = due.pore
          kernel.upload({ ...held, pore })
        }
        totals = await kernel.step(due.params, due.days)
        stale = true
      } catch {
        await giveUp()
      }
    },
    async sync(g) {
      if (cpu || !stale || g.ecosystem.fields !== held) return
      try {
        await kernel.download({ ...held, pore })
        stale = false
      } catch {
        await giveUp()
      }
    },
    dispose: () => kernel.dispose(),
  }
}
