/** What a load fetches. The fixture already fails any test that leaves the origin. */
import { gzipSync } from 'node:zlib'
import { WASM_KERNEL, expect, test } from './fixtures'

/**
 * Most the scripts `index.html` asks for may weigh together, gzipped. Over it, look at what moved
 * into the first load before raising it: three 0.188 once added 66 kB of WebGPU code this way, and
 * only a build warning said so.
 */
const FIRST_LOAD_KB = 490

test('the scripts of the first load stay within their budget', async ({ request, baseURL }) => {
  const html = await (await request.get('./')).text()
  const scripts = [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+\.js)"/g)].map((m) => m[1]!)
  // the entry, three vendor chunks, Rolldown's helpers and the offline cache's registration
  expect(scripts.length).toBeGreaterThanOrEqual(5)
  const sizes: Record<string, number> = {}
  for (const src of scripts) sizes[src] = Math.round(gzipSync(await (await request.get(new URL(src, baseURL).href)).body()).length / 100) / 10
  const total = Object.values(sizes).reduce((a, b) => a + b, 0)
  expect(total, `first-load scripts, kB gzip: ${JSON.stringify(sizes)}`).toBeLessThanOrEqual(FIRST_LOAD_KB)
})

/** `/assets/index-Ab12_-cd.js` → `assets/index.js`, seen from where the app is served (`root`). */
const normalise = (url: string, root: string) =>
  new URL(url).pathname.slice(new URL(root).pathname.length).replace(/-[\w-]{8}(\.(?:js|css))$/, '$1') || '/'

test('a plant-only load requests the entry, the vendor chunks, the sim worker, the CSS and one environment map', async ({ page, baseURL }) => {
  const requested = new Set<string>()
  page.on('request', (r) => requested.add(normalise(r.url(), baseURL!)))
  await page.goto('./?fresh')
  await expect(page.locator('canvas')).toBeVisible()
  // the worker has loaded its soil kernel
  await expect(page.getByTestId('sim-status')).toHaveAttribute('data-where', 'worker')
  await page.waitForLoadState('networkidle')
  // let the scene render a while: nothing may be fetched late either
  await page.waitForTimeout(3000)

  // the icons and the manifest are fetched at the browser's leisure
  for (const extra of ['icons/icon.svg', 'icons/icon-192.png', 'manifest.webmanifest']) requested.delete(extra)
  expect([...requested].sort()).toEqual([
    '/',
    // the textured ground under the plants, which the first load has no room for
    'assets/Ground.js',
    // the growth charts, after the first paint
    'assets/GrowthPanel.js',
    'assets/index.css',
    'assets/index.js',
    // Rolldown's module helpers: it always gives them a chunk of their own when there are manual groups
    'assets/rolldown-runtime.js',
    // the plant session runs off the page (issue #71); the soil kernels load after it
    'assets/sim.worker.js',
    ...(WASM_KERNEL ? ['assets/soil_kernel.js'] : []),
    'assets/vendor-r3f.js',
    'assets/vendor-react.js',
    'assets/vendor-three.js',
    'env/forest_slope_256.hdr',
    // registers the offline cache (which this run blocks; see offline.spec.ts)
    'registerSW.js',
  ])
})

for (const [button, chunk] of [
  ['Gem', /assets\/GemMode-[\w-]+\.js$/],
  ['Parasite', /assets\/ParasiteMode-[\w-]+\.js$/],
] as const) {
  test(`hovering the ${button} button preloads its chunk, and the mode then opens`, async ({ page }) => {
    await page.goto('./?fresh')
    await page.waitForLoadState('networkidle')
    const tab = page.locator('.mode-switch').getByRole('tab', { name: button })
    const fetched = page.waitForResponse(chunk)
    await tab.hover()
    expect((await fetched).ok()).toBe(true)
    await tab.click()
    await expect(page.locator(`.app.mode-${button.toLowerCase()} .sidebar .sim-controls`)).toBeVisible()
  })
}
