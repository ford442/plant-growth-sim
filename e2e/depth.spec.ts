/**
 * The depth buffer (`src/rendering/depthBuffer.ts`): reversed where the browser can, logarithmic on a
 * device without `EXT_clip_control`, and the same picture either way.
 */
import { MODES, capture, expect, openLab, pinViewport, selectView, test, waitForIdle, type Renderer } from './fixtures'
import type { Page } from '@playwright/test'

/** A browser without the extension, as far as anything on the page can tell. */
async function withoutClipControl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const { getExtension, getSupportedExtensions } = WebGL2RenderingContext.prototype
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return name === 'EXT_clip_control' ? null : (getExtension as (name: string) => unknown).call(this, name)
    } as typeof getExtension
    WebGL2RenderingContext.prototype.getSupportedExtensions = function () {
      return getSupportedExtensions.call(this)?.filter((name) => name !== 'EXT_clip_control') ?? null
    }
  })
}

/** Count the fragment shaders compiled from here on, and those of them that write their own depth. */
async function watchShaders(page: Page): Promise<() => Promise<{ fragment: number; writeDepth: number }>> {
  await page.addInitScript(() => {
    const seen = { fragment: 0, writeDepth: 0 }
    ;(window as unknown as { __shaders: object }).__shaders = seen
    const { shaderSource } = WebGL2RenderingContext.prototype
    WebGL2RenderingContext.prototype.shaderSource = function (shader, source) {
      if (this.getShaderParameter(shader, this.SHADER_TYPE) === this.FRAGMENT_SHADER) {
        seen.fragment++
        // the classic renderer keeps the write behind a define; the node one leaves it out altogether
        const guarded = source.includes('defined( USE_LOGARITHMIC_DEPTH_BUFFER )') && !source.includes('#define USE_LOGARITHMIC_DEPTH_BUFFER')
        if (/gl_FragDepth\s*=/.test(source) && !guarded) seen.writeDepth++
      }
      shaderSource.call(this, shader, source)
    }
  })
  return () => page.evaluate(() => (window as unknown as { __shaders: { fragment: number; writeDepth: number } }).__shaders)
}

for (const renderer of ['classic', 'webgpu'] as Renderer[]) {
  test(`${renderer}: reversed by default, and no material writes its own depth`, async ({ page }) => {
    const shaders = await watchShaders(page)
    await openLab(page, renderer)
    expect(await page.evaluate(() => window.__lab!.depth())).toBe('reversed')
    await waitForIdle(page)
    const { fragment, writeDepth } = await shaders()
    expect(fragment).toBeGreaterThan(0)
    expect(writeDepth).toBe(0)
  })

  test(`${renderer}: logarithmic without EXT_clip_control`, async ({ page }) => {
    const warnings: string[] = []
    page.on('console', (message) => message.type() === 'warning' && warnings.push(message.text()))
    const shaders = await watchShaders(page)
    await withoutClipControl(page)
    await openLab(page, renderer)
    expect(await page.evaluate(() => window.__lab!.depth())).toBe('log')
    await waitForIdle(page)
    expect((await shaders()).writeDepth).toBeGreaterThan(0)
    // three was never asked for what it cannot give
    expect(warnings.filter((w) => /reversed depth/i.test(w))).toEqual([])
  })
}

/** The views with the closest layers, and those with shaders of our own. */
const FALLBACK_VIEWS: [mode: string, scale: string][] = [
  ['plant', 'architecture'],
  ['plant', 'cellular'],
  ['gem', 'cut'],
  ['parasite', 'slice'],
]

test.describe('without EXT_clip_control the picture is the baseline', () => {
  test.skip(process.platform !== 'linux', 'baselines are recorded on Linux')
  // `visual.spec.ts` records these files; this only ever compares
  // eslint-disable-next-line no-empty-pattern
  test.beforeEach(({}, testInfo) => test.skip(testInfo.config.updateSnapshots === 'all' || testInfo.config.updateSnapshots === 'changed'))

  for (const [id, scale] of FALLBACK_VIEWS) {
    test(`${id} / ${scale}`, async ({ page }) => {
      await withoutClipControl(page)
      await openLab(page)
      await pinViewport(page)
      await selectView(page, MODES.find((m) => m.id === id)!, scale)
      await page.evaluate(() => window.__lab!.run(20))
      await waitForIdle(page)
      expect(await page.evaluate(() => window.__lab!.depth())).toBe('log')
      expect(await capture(page)).toMatchSnapshot(`${id}-${scale}.png`, { maxDiffPixelRatio: 0.03, threshold: 0.25 })
    })
  }
})
