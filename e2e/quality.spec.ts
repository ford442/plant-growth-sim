/** On-demand rendering, the debug panel and Save PNG. */
import { expect, openLab, test, waitForIdle } from './fixtures'

const frames = (page: import('@playwright/test').Page) => page.evaluate(() => window.__lab!.frames())

test('a paused, untouched scene renders no frames; a hand on the view or Play wakes it', async ({ page }) => {
  await openLab(page)
  await waitForIdle(page)
  const idle = await frames(page)
  await page.waitForTimeout(3000)
  expect(await frames(page)).toBe(idle)

  await page.locator('canvas').hover()
  await expect.poll(() => frames(page)).toBeGreaterThan(idle)
  await waitForIdle(page)

  const before = await frames(page)
  await page.getByRole('button', { name: '▶ Play' }).click()
  await expect.poll(() => frames(page)).toBeGreaterThan(before + 5)
})

test('?debug=1 shows frame statistics, and idle when paused', async ({ page }) => {
  await page.goto('/?e2e=1&fresh&debug=1&quality=medium')
  const stats = page.locator('.debug-stats')
  await expect(stats).toContainText('medium (pinned)')
  await expect(stats).toContainText('draw calls')
  await expect(stats.locator('div', { hasText: 'frame' }).first()).toBeVisible()
  await expect(stats).toContainText('idle', { timeout: 30_000 })
})

test('Save PNG downloads a picture of the view', async ({ page }) => {
  await openLab(page)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /Save PNG/ }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^plantlab-plant-.*\.png$/)
  const chunks: Buffer[] = []
  for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer)
  const png = Buffer.concat(chunks)
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(png.length).toBeGreaterThan(10_000)
})
