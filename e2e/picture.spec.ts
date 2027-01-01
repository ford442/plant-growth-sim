/** What the picture is made with: its multisampled buffer, the light of its sky, the ground, and the header over it. */
import type { Page } from '@playwright/test'
import { MODES, capture, expect, openLab, selectView, test, waitForIdle, type Renderer } from './fixtures'

const PLANT = MODES[0]!

/** Count the page's live multisampled colour buffers, from before it makes any. */
async function countMultisampled(page: Page): Promise<() => Promise<{ canvas: boolean; buffers: number }>> {
  await page.addInitScript(() => {
    const live = new Map<WebGLRenderbuffer | null, number>()
    Object.assign(window, { __multisampled: live })
    const gl = WebGL2RenderingContext.prototype
    let bound: WebGLRenderbuffer | null = null
    const { bindRenderbuffer, renderbufferStorageMultisample, deleteRenderbuffer } = gl
    gl.bindRenderbuffer = function (target, buffer) {
      bound = buffer
      return bindRenderbuffer.call(this, target, buffer)
    }
    gl.renderbufferStorageMultisample = function (target, samples, format, width, height) {
      if (samples > 0) live.set(bound, format)
      else live.delete(bound)
      return renderbufferStorageMultisample.call(this, target, samples, format, width, height)
    }
    gl.deleteRenderbuffer = function (buffer) {
      live.delete(buffer)
      return deleteRenderbuffer.call(this, buffer)
    }
  })
  return () =>
    page.evaluate(() => {
      const gl = document.querySelector<HTMLCanvasElement>('.viewport canvas')!.getContext('webgl2')!
      const depth: number[] = [gl.DEPTH_COMPONENT16, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT32F, gl.DEPTH24_STENCIL8, gl.DEPTH32F_STENCIL8]
      const live = (window as unknown as { __multisampled: Map<unknown, number> }).__multisampled
      return { canvas: gl.getContextAttributes()!.antialias!, buffers: [...live.values()].filter((format) => !depth.includes(format)).length }
    })
}

for (const renderer of ['classic', 'webgpu'] satisfies Renderer[]) {
  test(`${renderer}: one multisampled colour buffer, with the post pass and without`, async ({ page }) => {
    const multisampled = await countMultisampled(page)
    await openLab(page, renderer)
    // architecture has a pass, the roots none: both are antialiased, and neither twice
    for (const scale of ['architecture', 'roots']) {
      await selectView(page, PLANT, scale)
      await waitForIdle(page)
      expect(await multisampled(), scale).toEqual({ canvas: false, buffers: 1 })
    }
  })
}

test('the simulated sky lights the scene, asleep too, and the fixed map under manual weather', async ({ page }) => {
  const environment = () => page.evaluate(() => window.__lab!.environment())
  await openLab(page)
  await expect.poll(environment).toBe('sky')
  await waitForIdle(page)
  expect(await environment()).toBe('sky') // (going to sleep renders the app again, which once put the fixed map back)

  await page.getByRole('checkbox', { name: /Manual weather/ }).check()
  await expect.poll(environment).not.toBe('sky')
  expect(await environment()).not.toBeNull()
})

test('the garden opens on its ground, and an overlay colours the block instead', async ({ page }) => {
  await openLab(page)
  await selectView(page, PLANT, 'garden')
  const chips = page.locator('.soil-chips button')
  await expect(chips.filter({ hasText: 'None' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.soil-ramp')).toHaveCount(0)
  await waitForIdle(page)
  const ground = await capture(page)
  await chips.filter({ hasText: 'None' }).locator('xpath=following-sibling::button[1]').click()
  await expect(page.locator('.soil-ramp')).toBeVisible()
  await waitForIdle(page)
  expect((await capture(page)).equals(ground)).toBe(false)
})

test('the header keeps to one row on a laptop', async ({ page }) => {
  await openLab(page, 'classic', 'low')
  for (const mode of MODES) {
    await selectView(page, mode, Object.keys(mode.scales)[0]!)
    for (const width of [1366, 1440, 1536, 1920]) {
      await page.setViewportSize({ width, height: 800 })
      const height = await page.locator('.header').evaluate((e) => e.getBoundingClientRect().height)
      expect(height, `${mode.id} at ${width} px`).toBeLessThan(80)
    }
  }
})
