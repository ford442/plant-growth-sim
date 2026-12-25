/** Every mode × scale tab × renderer: it draws something, on the expected backend, without an error. */
import { MODES, contrast, expect, openLab, selectView, test, type Renderer } from './fixtures'

/**
 * Above this, the canvas is showing something rather than one flat colour (which scores 0).
 * Low, because some views are dim: a lone host cell before it holds a vacuole scores 3.
 */
const MIN_CONTRAST = 1

test('test hook advances the plant synchronously', async ({ page }) => {
  await openLab(page)
  const [before, after] = await page.evaluate(() => {
    const before = window.__lab!.steps()
    window.__lab!.run(2)
    return [before, window.__lab!.steps()]
  })
  expect(after).toBeGreaterThan(before!)
})

for (const renderer of ['classic', 'webgpu'] as Renderer[]) {
  for (const mode of MODES) {
    for (const scale of Object.keys(mode.scales)) {
      test(`${mode.id} / ${scale} / ${renderer}`, async ({ page }) => {
        await openLab(page, renderer)
        await selectView(page, mode, scale)
        // a little growth, so the simulation and every view's update path run at least once
        await page.evaluate(() => window.__lab!.run(2))

        await expect.poll(() => contrast(page), { message: 'the canvas is blank' }).toBeGreaterThan(MIN_CONTRAST)
        // headless Chromium has no WebGPU adapter: the node renderer runs on its WebGL2 backend
        const expected = renderer === 'webgpu' && mode.nodeReady ? 'webgl2-nodes' : 'webgl'
        await expect.poll(() => page.evaluate(() => window.__lab!.renderer())).toBe(expected)
      })
    }
  }
}
