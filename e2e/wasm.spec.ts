/** The C++ soil kernel in the browser: `soilBackend.ts`, in the sim worker, end to end. */
import { WASM_KERNEL, expect, test } from './fixtures'

test.skip(!WASM_KERNEL, 'the C++ soil kernel is not built (npm run build:wasm, needs emsdk)')

test('?soil=wasm steps the garden with the WASM kernel in the sim worker', async ({ page }) => {
  await page.goto('/?e2e=1&fresh&soil=wasm')
  const status = page.getByTestId('sim-status')
  await expect(status).toHaveAttribute('data-where', 'worker')
  await expect(status).toHaveAttribute('data-soil', 'wasm')

  // a day of plant steps: the soil steps every sixth, so the kernel has really run
  await page.getByRole('button', { name: '▶ Play' }).click()
  await expect.poll(() => page.evaluate(() => window.__lab!.steps())).toBeGreaterThan(48)
  await expect(status).toHaveAttribute('data-where', 'worker')
  await expect(status).toHaveAttribute('data-soil', 'wasm')
})
