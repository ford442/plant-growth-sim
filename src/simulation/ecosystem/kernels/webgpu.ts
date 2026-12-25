/// <reference types="@webgpu/types" />
/**
 * The soil kernel on a WebGPU device (compute shaders: `soilShader.ts`).
 *
 * The volume lives in storage buffers, two copies that swap roles every step. Only the coarse
 * totals come back each step (16 bytes a plant and 16 a row); the fields are read back when
 * someone asks (`download`: a save, or the garden view a few times a second).
 *
 * It owns its own device. The renderer's belongs to the main thread, and a `GPUDevice` and its
 * buffers cannot cross to a worker, so the view cannot draw from these buffers directly.
 */
import {
  compileStep,
  constantCount,
  createTotals,
  gridCells,
  MAX_SOIL_PLANTS,
  type AsyncSoilKernel,
  type SoilGrid,
} from '../soilKernel'
import { ROW, soilShader } from './soilShader'

/**
 * How far this backend may be from `js` after 48 steps, relative to the largest value of a field.
 * WGSL lets a device round, fuse and approximate (a division is good to 2.5 ulp), so the two drift
 * apart at the last few bits and stay there: the physics is dissipative, errors do not grow.
 */
export const WEBGPU_TOLERANCE = 1e-4

const PASSES = ['columns', 'diffuse', 'drink', 'gather'] as const

/**
 * The kernel on this machine's GPU, or null: no WebGPU here, no real adapter (a software one is
 * slower than the CPU kernels; `allowSoftware` is for the conformance page), or a refused device.
 */
export async function createWebGpuKernel(grid: SoilGrid, { allowSoftware = false } = {}): Promise<AsyncSoilKernel | null> {
  const gpu = typeof navigator === 'undefined' ? undefined : (navigator as Partial<Navigator>).gpu
  if (!gpu || grid.nx > ROW) return null
  let device: GPUDevice
  let pipelines: GPUComputePipeline[]
  let layout: GPUBindGroupLayout
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter || (adapter.info?.isFallbackAdapter && !allowSoftware)) return null
    device = await adapter.requestDevice()
    const kinds: GPUBufferBindingType[] = ['storage', 'storage', 'read-only-storage', 'storage', 'read-only-storage', 'read-only-storage', 'storage', 'storage']
    layout = device.createBindGroupLayout({
      entries: kinds.map((type, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } })),
    })
    const module = device.createShaderModule({ code: soilShader(grid) })
    const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
    pipelines = await Promise.all(
      PASSES.map((entryPoint) => device.createComputePipelineAsync({ layout: pipelineLayout, compute: { module, entryPoint } })),
    )
  } catch {
    return null
  }

  const { nx, nz, nk } = grid
  const cells = gridCells(grid)
  const buffer = (bytes: number, usage: number) => device.createBuffer({ size: bytes, usage })
  const { STORAGE, COPY_DST, COPY_SRC, MAP_READ } = GPUBufferUsage
  const states = [buffer(cells * 8, STORAGE | COPY_DST | COPY_SRC), buffer(cells * 8, STORAGE | COPY_DST | COPY_SRC)]
  const pore = buffer(cells * 4, STORAGE | COPY_DST)
  const uptake = buffer(cells * 4, STORAGE | COPY_SRC)
  const constants = new Float32Array(constantCount(grid))
  const constantBuffer = buffer(constants.byteLength, STORAGE | COPY_DST)

  // the `Roots` struct of the shader: count, pull, boxes, layers, then the three profiles
  const HEAD = 4 + MAX_SOIL_PLANTS + MAX_SOIL_PLANTS * 4 + MAX_SOIL_PLANTS
  const rootBytes = new ArrayBuffer((HEAD + MAX_SOIL_PLANTS * (nx + nz + nk)) * 4)
  const rootF32 = new Float32Array(rootBytes)
  const rootU32 = new Uint32Array(rootBytes)
  const rootBuffer = buffer(rootBytes.byteLength, STORAGE | COPY_DST)

  const rows = buffer(nz * nk * MAX_SOIL_PLANTS * 16, STORAGE)
  const totalBytes = (MAX_SOIL_PLANTS + nz) * 16
  const totals = buffer(totalBytes, STORAGE | COPY_SRC)
  const totalStaging = buffer(totalBytes, MAP_READ | COPY_DST)
  const fieldStaging = buffer(cells * 12, MAP_READ | COPY_DST)

  // group[i] reads states[i] and writes the other
  const groups = [0, 1].map((i) =>
    device.createBindGroup({
      layout,
      entries: [states[i], states[1 - i], pore, uptake, constantBuffer, rootBuffer, rows, totals].map((b, binding) => ({ binding, resource: { buffer: b } })),
    }),
  )
  let current = 0
  let lost: string | null = null
  void device.lost.then((info) => void (lost = info.message || info.reason || 'device lost'))

  const interleaved = new Float32Array(cells * 2)
  return {
    id: 'webgpu',
    grid,
    upload(fields) {
      for (let i = 0; i < cells; i++) {
        interleaved[2 * i] = fields.water[i]
        interleaved[2 * i + 1] = fields.solute[i]
      }
      device.queue.writeBuffer(states[current], 0, interleaved)
      device.queue.writeBuffer(pore, 0, fields.pore as Float32Array<ArrayBuffer>)
    },
    async step(params, days) {
      if (lost) throw new Error(`the GPU was lost: ${lost}`)
      compileStep(constants, grid, params, days)
      const { roots } = params
      rootU32[0] = roots.count
      rootF32.set(roots.pull, 4)
      for (let p = 0; p < MAX_SOIL_PLANTS; p++) {
        for (let j = 0; j < 4; j++) rootU32[4 + MAX_SOIL_PLANTS + p * 4 + j] = roots.box[p * 5 + j]
        rootU32[4 + MAX_SOIL_PLANTS * 5 + p] = roots.box[p * 5 + 4]
      }
      rootF32.set(roots.x, HEAD)
      rootF32.set(roots.z, HEAD + MAX_SOIL_PLANTS * nx)
      rootF32.set(roots.k, HEAD + MAX_SOIL_PLANTS * (nx + nz))
      device.queue.writeBuffer(constantBuffer, 0, constants)
      device.queue.writeBuffer(rootBuffer, 0, rootBytes)

      const encoder = device.createCommandEncoder()
      const pass = encoder.beginComputePass()
      pass.setBindGroup(0, groups[current])
      const size: [number, number][] = [[nz, 1], [nz, nk], [nz, nk], [MAX_SOIL_PLANTS, 1]]
      pipelines.forEach((pipeline, i) => {
        pass.setPipeline(pipeline)
        pass.dispatchWorkgroups(...size[i])
      })
      pass.end()
      encoder.copyBufferToBuffer(totals, 0, totalStaging, 0, totalBytes)
      device.queue.submit([encoder.finish()])
      current = 1 - current

      await totalStaging.mapAsync(GPUMapMode.READ)
      const t = new Float32Array(totalStaging.getMappedRange())
      const out = createTotals()
      for (let p = 0; p < roots.count; p++) {
        const [taken, reachable, calcium, density] = t.subarray(p * 4, p * 4 + 4)
        out.uptake[p] = taken * roots.pull[p]
        out.potential[p] = reachable * params.rootUptake
        out.calcium[p] = density > 0 ? calcium / density : 0
      }
      for (let z = 0; z < nz; z++) {
        const o = (MAX_SOIL_PLANTS + z) * 4
        out.runoff += t[o]
        out.evaporated += t[o + 1]
        out.drained += t[o + 2]
      }
      totalStaging.unmap()
      return out
    },
    async download(fields) {
      if (lost) throw new Error(`the GPU was lost: ${lost}`)
      const encoder = device.createCommandEncoder()
      encoder.copyBufferToBuffer(states[current], 0, fieldStaging, 0, cells * 8)
      encoder.copyBufferToBuffer(uptake, 0, fieldStaging, cells * 8, cells * 4)
      device.queue.submit([encoder.finish()])
      await fieldStaging.mapAsync(GPUMapMode.READ)
      const t = new Float32Array(fieldStaging.getMappedRange())
      for (let i = 0; i < cells; i++) {
        fields.water[i] = t[2 * i]
        fields.solute[i] = t[2 * i + 1]
      }
      fields.uptake.set(t.subarray(cells * 2))
      fieldStaging.unmap()
    },
    dispose() {
      device.destroy()
    },
  }
}
