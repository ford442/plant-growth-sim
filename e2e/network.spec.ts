/** What a load fetches. The fixture already fails any test that leaves the origin. */
import { expect, test } from './fixtures'

/** `/assets/index-Ab12_-cd.js` → `assets/index.js`. */
const normalise = (url: string) => new URL(url).pathname.slice(1).replace(/-[\w-]{8}(\.(?:js|css))$/, '$1') || '/'

test('a plant-only load requests the entry, the vendor chunks, the sim worker, the CSS and one environment map', async ({ page }) => {
  const requested = new Set<string>()
  page.on('request', (r) => requested.add(normalise(r.url())))
  await page.goto('/?fresh')
  await expect(page.locator('canvas')).toBeVisible()
  await page.waitForLoadState('networkidle')
  // let the scene render a while: nothing may be fetched late either
  await page.waitForTimeout(3000)

  requested.delete('vite.svg') // the tab icon, fetched at the browser's leisure
  expect([...requested].sort()).toEqual([
    '/',
    'assets/index.css',
    'assets/index.js',
    // the plant session runs off the page (issue #71); the soil kernels load after it
    'assets/sim.worker.js',
    'assets/vendor-r3f.js',
    'assets/vendor-react.js',
    'assets/vendor-three.js',
    'env/forest_slope_1k.hdr',
  ])
})

for (const [button, chunk] of [
  ['Gem', /assets\/GemMode-[\w-]+\.js$/],
  ['Parasite', /assets\/ParasiteMode-[\w-]+\.js$/],
] as const) {
  test(`hovering the ${button} button preloads its chunk, and the mode then opens`, async ({ page }) => {
    await page.goto('/?fresh')
    await page.waitForLoadState('networkidle')
    const tab = page.locator('.mode-switch').getByRole('tab', { name: button })
    const fetched = page.waitForResponse(chunk)
    await tab.hover()
    expect((await fetched).ok()).toBe(true)
    await tab.click()
    await expect(page.locator(`.app.mode-${button.toLowerCase()} .sidebar .sim-controls`)).toBeVisible()
  })
}
