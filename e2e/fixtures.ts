/**
 * What every browser test shares: the page must log no error and no three.js deprecation warning,
 * and ask nothing of another origin (all checked after each test), and helpers to drive the app.
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test as base, type Page } from '@playwright/test'
import '../src/labHookTypes'

export const test = base.extend<{ clean: void }>({
  clean: [
    async ({ context, baseURL }, use) => {
      const problems: string[] = []
      const origin = new URL(baseURL!).origin
      context.on('request', (request) => {
        const url = new URL(request.url())
        if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin) problems.push(`request left the origin: ${url.href}`)
      })
      context.on('weberror', (e) => problems.push(`pageerror: ${e.error().message}`))
      context.on('console', (message) => {
        if (message.type() === 'error') problems.push(`console.error: ${message.text()} (${message.location().url})`)
        if (message.type() === 'warning' && /^THREE\..*deprecat/i.test(message.text())) problems.push(`console.warn: ${message.text()}`)
      })
      await use()
      expect(problems).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
export { VIEWPORTS } from './viewports'

/**
 * Whether the build under test should hold the C++ soil kernel (`npm run build:wasm`, needs emsdk).
 * CI must: a missing kernel there fails the tests that expect it instead of skipping them.
 */
export const WASM_KERNEL =
  !!process.env['CI'] || existsSync(fileURLToPath(new URL('../src/simulation/ecosystem/kernels/generated/soil_kernel.mjs', import.meta.url)))

export type Renderer = 'classic' | 'webgpu'

export interface ModeUnderTest {
  id: 'plant' | 'gem' | 'parasite'
  /** The mode switch button. */
  button: string
  /** Scale tab labels, by scale id. */
  scales: Record<string, string>
  /** Whether `?renderer=webgpu` reaches it (`NODE_READY_MODES`). */
  nodeReady: boolean
}

/** Every mode and scale: `smoke.spec.ts` opens them on a desktop, `responsive.spec.ts` on a phone and a tablet. */
export const MODES: ModeUnderTest[] = [
  { id: 'plant', button: 'Plant', scales: { macro: 'Macro', garden: 'Garden', architecture: 'Architecture', leaf: 'Leaf', cellular: 'Cellular', roots: 'Roots' }, nodeReady: true },
  { id: 'gem', button: 'Gem', scales: { formation: 'Formation', crystal: 'Crystal', cut: 'Cut', lattice: 'Lattice' }, nodeReady: true },
  {
    id: 'parasite',
    button: 'Parasite',
    scales: {
      environment: 'Soil',
      field: 'Field',
      tissue: 'Tissue',
      slice: 'Cyst garden',
      cell: 'Cell / PV',
      organelle: 'Organelle',
      sandbox: 'Lytic cycle',
    },
    nodeReady: false,
  },
]

/**
 * A new session, paused at its first step, at full quality (unless told) and detail whatever the machine. The
 * plants run on the page: `__lab.run` is synchronous, and the sim worker answers one tick at a
 * time, so it would drop nearly all of a run (`network.spec.ts` loads the app with the worker).
 * `extra` is added to the address as it is.
 */
export async function openLab(page: Page, renderer: Renderer = 'classic', quality: 'low' | 'high' = 'high', extra = ''): Promise<void> {
  const query = renderer === 'webgpu' ? '&renderer=webgpu' : ''
  await page.goto(`/?e2e=1&fresh&quality=${quality}&lod=high&worker=off${query}${extra}`)
  await page.waitForFunction(() => window.__lab?.renderer() != null && window.__lab.frames() > 0)
}

export async function selectView(page: Page, mode: ModeUnderTest, scale: string): Promise<void> {
  if (mode.id !== 'plant') await page.locator('.mode-switch').getByRole('tab', { name: mode.button }).click()
  await page.locator('.scale-tabs button', { hasText: mode.scales[scale]! }).click()
  await expect(page.locator(`.app.mode-${mode.id}`)).toBeVisible()
  // the mode's chunk has arrived once its sidebar has
  await expect(page.locator('.sidebar .sim-controls')).toBeVisible()
}

/**
 * Wait until the paused scene has stopped rendering and stays stopped: the loop is asleep and two
 * seconds in a row add no frame. A frame that arrives late (something loading) starts the wait
 * again, so no exact count is ever relied on.
 */
export async function waitForIdle(page: Page): Promise<void> {
  const sample = () => page.evaluate(() => ({ idle: window.__lab!.idle(), frames: window.__lab!.frames() }))
  await expect
    .poll(
      async () => {
        const first = await sample()
        for (let second = 0; second < 2; second++) {
          await page.waitForTimeout(1000)
          const now = await sample()
          if (!first.idle || !now.idle || now.frames !== first.frames) return false
        }
        return true
      },
      { timeout: 60_000, message: 'the paused scene never went idle' },
    )
    .toBe(true)
}

/**
 * Hold the 3D view at one size. What the header and footer leave over depends on how their text and
 * pickers wrap, and a screenshot must not.
 */
export async function pinViewport(page: Page): Promise<void> {
  await page.addStyleTag({ content: '.main > .viewport { flex: none; width: 980px; height: 644px; }' })
  await expect.poll(() => page.locator('.viewport canvas').evaluate((c: HTMLCanvasElement) => [c.width, c.height])).toEqual([980, 644])
}

/** The 3D view as PNG bytes. */
export async function capture(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => window.__lab!.capture())
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
}

/**
 * Standard deviation of the picture's brightness, 0–255: 0 for a blank canvas. −1 while there is
 * no view to read (a mode switch that changes backend replaces the canvas), so a poll retries.
 */
export async function contrast(page: Page): Promise<number> {
  return page.evaluate(async () => {
    if (window.__lab!.renderer() === null) return -1
    const url = await window.__lab!.capture().catch(() => null)
    if (url === null) return -1
    const image = await createImageBitmap(await (await fetch(url)).blob())
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    let sum = 0
    let squares = 0
    const n = data.length / 4
    for (let i = 0; i < data.length; i += 4) {
      const luma = 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!
      sum += luma
      squares += luma * luma
    }
    return Math.sqrt(Math.max(0, squares / n - (sum / n) ** 2))
  })
}
