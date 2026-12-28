/**
 * What someone who was sent a link gets. Runs against the local build like the rest, and against
 * the published site after a deploy (`E2E_BASE_URL`, `ci.yml`), so addresses here are relative.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import type { Page } from '@playwright/test'
import { WASM_KERNEL, expect, test } from './fixtures'

const readme = readFileSync(fileURLToPath(new URL('../README.md', import.meta.url)), 'utf8')

/** The query of the README's link that carries `param`, as an address on the site under test. */
function readmeLink(param: 's' | 'lesson'): string {
  const found = readme.match(new RegExp(`https://ford442\\.github\\.io/plant-growth-sim/(\\?${param}=[\\w.-]+)`))
  if (!found) throw new Error(`README.md has no ?${param}= link`)
  return `./${found[1]!}`
}

const stat = (page: Page, label: string) =>
  page.locator('.sidebar .stat', { hasText: new RegExp(`^${label}`) }).locator('.stat-value')

/** The plant section of the autosave, without the part-step the clock still holds (a link has none). */
async function savedPlant(page: Page): Promise<Record<string, unknown> | null> {
  const text = await page.evaluate(() => localStorage.getItem('plantlab.session'))
  if (!text) return null
  const plant = (JSON.parse(text) as { sections: { plant: Record<string, unknown> } }).sections.plant
  delete plant['clockAccumulator']
  return plant
}

test('a share link copied in one browser regrows the very same garden in another', async ({ page, context, browser, baseURL }) => {
  test.setTimeout(240_000)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('./?e2e=1&fresh&quality=low&worker=off')
  await page.waitForFunction(() => window.__lab?.renderer() != null && window.__lab.frames() > 0)
  await page.evaluate(() => window.__lab!.run(20))
  await page.getByRole('button', { name: '🔗 Share' }).click()
  await expect(page.locator('.toast', { hasText: 'Share link copied' })).toBeVisible()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link.startsWith(new URL('./?s=', baseURL).href)).toBe(true)
  // what the autosave writes as the page is left
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  const sent = (await savedPlant(page))!
  expect(sent['steps']).toBeGreaterThan(900)

  // another browser: nothing saved, and the simulation in its worker, as a visitor has it
  const other = await browser.newContext({ serviceWorkers: 'block' })
  const theirs = await other.newPage()
  await theirs.goto(link)
  await expect(theirs.locator('.toast', { hasText: 're-grown 20 days' })).toBeVisible({ timeout: 90_000 })
  await expect.poll(async () => (await savedPlant(theirs))?.['steps'], { timeout: 30_000 }).toBe(sent['steps'])
  expect(await savedPlant(theirs)).toEqual(sent)
  await other.close()
})

test('the README’s share link opens', async ({ page }) => {
  test.setTimeout(240_000)
  await page.goto(readmeLink('s'))
  await expect(page.locator('.toast', { hasText: 're-grown 100 days' })).toBeVisible({ timeout: 150_000 })
  await expect(stat(page, 'Age')).toHaveText('100.0 d')
  await expect(stat(page, 'Stage')).toHaveText('In flower')
})

test('the README’s lesson link starts the lesson, once', async ({ page }) => {
  await page.goto(readmeLink('lesson'))
  await expect(page.locator('.lesson-card .lesson-progress')).toHaveText('Step 1 of 9')
  expect(new URL(page.url()).search).toBe('')
})

test('a lesson link reaches a mode that is loaded on demand', async ({ page }) => {
  await page.goto('./?fresh&lesson=latency')
  await expect(page.locator('.app.mode-parasite')).toBeVisible()
  await expect(page.locator('.lesson-card')).toBeVisible()
})

test('the Renderer panel says which transport and soil kernel are live', async ({ page }) => {
  // the published site cannot send the isolation headers, so frames are always transferred
  const line = (kernel: string) => `Simulation in a worker (transferred frames), soil kernel: ${kernel}.`
  await page.goto('./?fresh')
  await expect(page.getByTestId('sim-status')).toHaveText(line(WASM_KERNEL ? 'wasm' : 'js'))
  expect(readme).toContain(line('wasm'))
})

test('the manifest and its icons are served beside the app', async ({ page }) => {
  await page.goto('./?fresh')
  const address = await page.locator('link[rel="manifest"]').evaluate((l: HTMLLinkElement) => l.href)
  const manifest = (await (await page.request.get(address)).json()) as { start_url: string; icons: { src: string }[] }
  expect(new URL(manifest.start_url, address).href).toBe(new URL('./', page.url()).href)
  for (const { src } of manifest.icons) expect((await page.request.get(new URL(src, address).href)).ok()).toBe(true)
})

// a report, not a budget: the number to look at is the one from the published site
test('what a cold load costs', async ({ page, context }) => {
  // the browser reports no size for a worker's own script: fetch it again and gzip it, and say so
  const size = async (url: string, reported: number): Promise<[string, number]> => {
    const path = new URL(url).pathname
    if (reported > 0) return [path, reported]
    return [`${path} (gzip estimate)`, gzipSync(await (await page.request.get(url)).body()).length]
  }
  const rows: Promise<[string, number]>[] = []
  context.on('requestfinished', (request) => rows.push(request.sizes().then((s) => size(request.url(), s.responseBodySize))))
  await page.goto('./?fresh')
  await expect(page.getByTestId('sim-status')).toHaveAttribute('data-where', 'worker')
  await page.waitForLoadState('networkidle')
  const sizes = (await Promise.all(rows)).sort((a, b) => b[1] - a[1])
  const total = sizes.reduce((sum, [, bytes]) => sum + bytes, 0)
  const report = [...sizes, ['total', total] as const].map(([path, bytes]) => `| ${path} | ${(bytes / 1000).toFixed(1)} |`)
  const table = ['### Cold load, kB over the wire', '', '| file | kB |', '| - | -: |', ...report, ''].join('\n')
  console.log(table)
  if (process.env['GITHUB_STEP_SUMMARY']) appendFileSync(process.env['GITHUB_STEP_SUMMARY'], table)
  expect(total).toBeGreaterThan(0)
})
