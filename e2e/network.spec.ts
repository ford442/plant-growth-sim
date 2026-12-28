/** What a load fetches. The fixture already fails any test that leaves the origin. */
import { WASM_KERNEL, expect, test } from './fixtures'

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
    'env/forest_slope_1k.hdr',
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
