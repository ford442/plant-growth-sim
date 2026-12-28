/** After one visit online the app opens with no network, and plant mode works. */
import { expect, test } from './fixtures'

test.use({ serviceWorkers: 'allow' })

test('plant mode loads and runs offline', async ({ page, context }) => {
  // this first page is not yet the service worker's to serve: let it fetch what it wants before the network goes
  const map = page.waitForResponse(/\/env\/.+\.hdr$/)
  await page.goto('./?fresh')
  await (await map).finished()
  await expect(page.getByTestId('sim-status')).toHaveAttribute('data-where', 'worker')
  await page.waitForLoadState('networkidle')
  await expect(page.locator('canvas')).toBeVisible()
  // the worker has installed, which is after the whole precache is in
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await context.setOffline(true)

  await page.reload()
  await expect(page.locator('canvas')).toBeVisible()
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  // every plant view draws, from the cache
  for (const name of ['Cellular', 'Roots', 'Architecture']) {
    await page.locator('.scale-tabs button', { hasText: name }).click()
    await expect(page.locator('.sidebar .sim-controls')).toBeVisible()
  }
  // the simulation steps: its worker came out of the cache too
  const day = () => page.locator('.sidebar .stat', { hasText: /^Age/ }).locator('.stat-value').innerText()
  const before = await day()
  await expect.poll(day, { timeout: 30_000 }).not.toBe(before)
  // a lesson's chunk is precached
  await page.locator('[data-lesson-start="liebig"]').click()
  await expect(page.locator('.lesson-card')).toBeVisible()
})
