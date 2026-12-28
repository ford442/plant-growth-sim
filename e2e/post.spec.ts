/** The post pass (`src/rendering/post/`): what it adds, and that it leaves everything else exactly as it was. */
import type { Page } from '@playwright/test'
import { MODES, capture, expect, openLab, pinViewport, selectView, test, waitForIdle, type Renderer } from './fixtures'

/** One view after a short run, as PNG bytes. */
async function picture(page: Page, options: { renderer?: Renderer; quality?: 'low' | 'high'; post: boolean; view: [mode: string, scale: string]; gem?: string }): Promise<Buffer> {
  const [mode, scale] = options.view
  await openLab(page, options.renderer, options.quality, options.post ? '' : '&post=off')
  await pinViewport(page)
  await selectView(page, MODES.find((m) => m.id === mode)!, scale)
  if (options.gem) await page.locator('.species-btn', { hasText: options.gem }).click()
  await page.evaluate(() => window.__lab!.run(20))
  await waitForIdle(page)
  return capture(page)
}

/** Share of pixels that differ, in the top tenth of the picture (sky, or nothing) and below it. */
async function difference(page: Page, a: Buffer, b: Buffer): Promise<{ top: number; rest: number; darker: number }> {
  return page.evaluate(
    async (urls) => {
      const [p, q] = await Promise.all(
        urls.map(async (url) => {
          const image = await createImageBitmap(await (await fetch(url)).blob())
          const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!
          context.drawImage(image, 0, 0)
          return context.getImageData(0, 0, image.width, image.height)
        }),
      )
      const split = Math.floor(p!.height / 10) * p!.width
      const total = p!.width * p!.height
      const count = { top: 0, rest: 0, darker: 0 }
      for (let i = 0; i < total; i++) {
        const [r, g, b] = [0, 1, 2].map((c) => q!.data[i * 4 + c]! - p!.data[i * 4 + c]!) as [number, number, number]
        if (r === 0 && g === 0 && b === 0) continue
        count[i < split ? 'top' : 'rest']++
        if (r + g + b < 0) count.darker++
      }
      return { top: count.top / split, rest: count.rest / (total - split), darker: count.darker / Math.max(1, count.top + count.rest) }
    },
    [a, b].map((png) => `data:image/png;base64,${png.toString('base64')}`),
  )
}

test('ambient occlusion only darkens, and leaves the background bit for bit', async ({ page }) => {
  const view: [string, string] = ['gem', 'formation']
  const without = await picture(page, { view, post: false })
  const { top, rest, darker } = await difference(page, without, await picture(page, { view, post: true }))
  expect(top).toBe(0)
  expect(rest).toBeGreaterThan(0.01)
  expect(rest).toBeLessThan(0.5)
  expect(darker).toBeGreaterThan(0.98)
})

test('low quality draws no pass at all', async ({ page }) => {
  // at high this view does change: see the next test
  const view: [string, string] = ['gem', 'crystal']
  const without = await picture(page, { view, gem: 'Ruby', quality: 'low', post: false })
  expect((await picture(page, { view, gem: 'Ruby', quality: 'low', post: true })).equals(without)).toBe(true)
})

// (two tests: each picture is a page load and twenty days of growth, and four take a slow machine past the time limit)
test('a quartz does not glow', async ({ page }) => {
  const view: [string, string] = ['gem', 'crystal']
  const quartz = await picture(page, { view, post: false })
  expect(await difference(page, quartz, await picture(page, { view, post: true }))).toEqual({ top: 0, rest: 0, darker: 0 })
})

test('a ruby glows', async ({ page }) => {
  const view: [string, string] = ['gem', 'crystal']
  const ruby = await picture(page, { view, gem: 'Ruby', post: false })
  const glow = await difference(page, ruby, await picture(page, { view, gem: 'Ruby', post: true }))
  expect(glow.rest).toBeGreaterThan(0.05)
  expect(glow.darker).toBeLessThan(0.05) // the dither
})

test('the node renderer shades the same view with its own pass', async ({ page }) => {
  const warnings: string[] = []
  page.on('console', (message) => message.text().includes('[Post]') && warnings.push(message.text()))
  const view: [string, string] = ['gem', 'formation']
  const without = await picture(page, { view, renderer: 'webgpu', post: false })
  const loaded = page.waitForRequest(/nodePost-/)
  const shaded = await picture(page, { view, renderer: 'webgpu', post: true })
  await loaded
  expect(warnings).toEqual([])
  const { rest } = await difference(page, without, shaded)
  expect(rest).toBeGreaterThan(0.01)
})
