/**
 * Conformance and speed of the soil backends on this machine: `npm run dev`, then `/bench/soil.html`.
 * The table it prints is Markdown, for a pull request.
 */
import { createJsKernel } from '../src/simulation/ecosystem/kernels/js'
import { loadWasmKernel } from '../src/simulation/ecosystem/kernels/wasm'
import { createWebGpuKernel, WEBGPU_TOLERANCE } from '../src/simulation/ecosystem/kernels/webgpu'
import { GARDEN_GRID as GRID, gridCells, type SoilFields, type SoilTotals } from '../src/simulation/ecosystem/soilKernel'
import { fixtureFields, fixtureParams, worstError } from '../src/testing/soilFixture'

const DAYS = 1 / 8
const PLANTS = [0, 6, 16, 32]
const STEPS = 48
const lines: string[] = []
const out = document.getElementById('out')!
const print = (line: string) => {
  lines.push(line)
  out.textContent = lines.join('\n')
}

const errors = (a: SoilFields, b: SoilFields, ta: SoilTotals, tb: SoilTotals) =>
  Math.max(
    worstError(a.water, b.water),
    worstError(a.solute, b.solute),
    worstError(a.uptake, b.uptake),
    worstError(ta.uptake, tb.uptake),
    worstError(ta.potential, tb.potential),
    worstError(ta.calcium, tb.calcium),
    worstError([ta.runoff, ta.evaporated, ta.drained], [tb.runoff, tb.evaporated, tb.drained]),
  )

async function time(step: () => unknown, budgetMs = 500): Promise<number> {
  const samples: number[] = []
  const start = performance.now()
  while (samples.length < 5 || performance.now() - start < budgetMs) {
    const t = performance.now()
    await step()
    samples.push(performance.now() - t)
  }
  return samples.sort((a, b) => a - b)[samples.length >> 1]
}

async function main() {
  const js = createJsKernel(GRID)
  const wasm = await loadWasmKernel(GRID)
  const gpu = await createWebGpuKernel(GRID, { allowSoftware: new URLSearchParams(location.search).has('software') })
  print(`${gridCells(GRID).toLocaleString('en')} cells, steps of 1/8 day; ${STEPS} steps compared, median step time`)
  print(`wasm: ${wasm ? 'yes' : 'not built (npm run build:wasm)'}; webgpu: ${gpu ? 'yes' : 'no adapter'}`)
  print('')
  print('| plants | js ms | wasm ms | webgpu ms | wasm ÷ js | wasm error | webgpu error |')
  print('| -----: | ----: | ------: | --------: | --------: | ---------: | -----------: |')
  let ok = true
  for (const plants of PLANTS) {
    const wet = fixtureParams(GRID, plants)
    const dry = fixtureParams(GRID, plants, 0)
    const at = (i: number) => (i % 6 === 0 ? wet : dry)
    const run = (f: SoilFields, step: (f: SoilFields, i: number) => SoilTotals) => {
      let t!: SoilTotals
      for (let i = 0; i < STEPS; i++) t = step(f, i)
      return t
    }
    const a = fixtureFields(GRID)
    const ta = run(a, (f, i) => js.step(f, at(i), DAYS))
    const row = [String(plants), (await time(() => js.step(a, at(1), DAYS))).toFixed(2)]
    const reference = fixtureFields(GRID)
    run(reference, (f, i) => js.step(f, at(i), DAYS))

    let wasmError = '–'
    let speedup = '–'
    if (wasm) {
      const b = wasm.adopt(fixtureFields(GRID))
      const tb = run(b, (f, i) => wasm.step(f, at(i), DAYS))
      const e = errors(reference, b, ta, tb)
      ok &&= e === 0
      wasmError = e === 0 ? '0' : e.toExponential(1)
      const ms = await time(() => wasm.step(b, at(1), DAYS))
      speedup = `×${(Number(row[1]) / ms).toFixed(1)}`
      row.push(ms.toFixed(2))
    } else row.push('–')

    let gpuError = '–'
    if (gpu) {
      const b = fixtureFields(GRID)
      gpu.upload(b)
      let tb!: SoilTotals
      for (let i = 0; i < STEPS; i++) tb = await gpu.step(at(i), DAYS)
      await gpu.download(b)
      const e = errors(reference, b, ta, tb)
      ok &&= e < WEBGPU_TOLERANCE
      gpuError = e.toExponential(1)
      row.push((await time(() => gpu.step(at(1), DAYS))).toFixed(2))
    } else row.push('–')
    print(`| ${[...row, speedup, wasmError, gpuError].join(' | ')} |`)
  }
  print('')
  print(ok ? `PASS (wasm bit-identical, webgpu within ${WEBGPU_TOLERANCE})` : 'FAIL')
  gpu?.dispose()
  document.title = ok ? 'PASS' : 'FAIL'
}

main().catch((e: unknown) => {
  print(`FAIL ${String(e)}`)
  document.title = 'FAIL'
})
