/** Every mode × scale tab × renderer: it draws something, on the expected backend, without an error. */
import { MODES, contrast, expect, openLab, selectView, test, waitForIdle, type Renderer } from './fixtures'

/**
 * Above this, the canvas is showing something rather than one flat colour (which scores 0).
 * Low, because some views are dim: a lone host cell before it holds a vacuole scores 3.
 */
const MIN_CONTRAST = 1

for (const renderer of ['classic', 'webgpu'] as Renderer[]) {
  for (const mode of MODES) {
    for (const scale of Object.keys(mode.scales)) {
      test(`${mode.id} / ${scale} / ${renderer}`, async ({ page }) => {
        await openLab(page, renderer)
        await selectView(page, mode, scale)
        // a view added to the app must be added to `MODES`, or it is never opened here
        await expect(page.locator('.scale-tabs button')).toHaveCount(Object.keys(mode.scales).length)
        // a little growth, so the simulation and every view's update path run at least once
        await page.evaluate(() => window.__lab!.run(2))
        // read the canvas once the loop sleeps: on software GL a capture that has to queue behind
        // continuous rendering of a heavy view (the gem lattice) can outlast the whole timeout
        await waitForIdle(page)

        await expect.poll(() => contrast(page), { message: 'the canvas is blank' }).toBeGreaterThan(MIN_CONTRAST)
        // headless Chromium has no WebGPU adapter: the node renderer runs on its WebGL2 backend
        const expected = renderer === 'webgpu' && mode.nodeReady ? 'webgl2-nodes' : 'webgl'
        await expect.poll(() => page.evaluate(() => window.__lab!.renderer())).toBe(expected)
      })
    }
  }
}
