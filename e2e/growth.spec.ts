/** The growth curves, their files and the comparison, in a browser. */
import { readFileSync } from 'node:fs'
import { expect, openLab, test } from './fixtures'

test('the curves read by keyboard, by table and as a file, and take a second run beside them', async ({ page }) => {
  test.setTimeout(180_000)
  await openLab(page, 'classic', 'low')
  const panel = page.getByTestId('growth')
  await expect(panel).toContainText('The curves begin once')
  await page.evaluate(() => window.__lab!.run(8.1))

  // a line each, and the day's readings by keyboard
  await expect(panel.locator('.chart-line')).toHaveCount(5)
  const chart = panel.locator('.chart-rows')
  await chart.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(chart).toHaveAttribute('aria-label', /day 7\./)
  await expect(panel.locator('[aria-live]')).toContainText(/^day 7, Height \d.*held back by: \S/)

  // the table and the file have the same days
  await panel.locator('.chart-table summary').click()
  await expect(panel.locator('.chart-table tbody tr')).toHaveCount(9)
  const waiting = page.waitForEvent('download')
  await page.getByRole('group', { name: 'Download growth data' }).getByRole('button', { name: 'History' }).click()
  const file = await waiting
  expect(file.suggestedFilename()).toMatch(/^plantlab-history-.*\.csv$/)
  const [head, ...days] = readFileSync(await file.path(), 'utf8').trim().split('\r\n')
  expect(days).toHaveLength(9)
  const height = Number(days[8]!.split(',')[head!.split(',').indexOf('height_m')])
  await expect(panel.locator('.chart-table tbody tr').nth(8).locator('td').first()).toHaveText(height.toFixed(2))

  // what if it had been warmer all along
  const steps = await page.evaluate(() => window.__lab!.steps())
  await panel.getByLabel('What to change').selectOption({ label: 'Climate' })
  await panel.getByLabel('Change it to').selectOption({ label: 'Tropical' })
  await panel.getByRole('button', { name: 'Compare' }).click()
  await expect(panel.locator('.chart-legend')).toContainText('Climate: Tropical', { timeout: 90_000 })
  await expect(panel.locator('.chart-line')).toHaveCount(10)
  await expect(panel.locator('.chart-table tbody tr').nth(8).locator('td').first()).toHaveText(/^\d\.\d\d \/ \d\.\d\d$/)
  // the garden itself has not moved, and is paused as it was
  expect(await page.evaluate(() => window.__lab!.steps())).toBe(steps)
  await panel.getByRole('button', { name: 'Clear' }).click()
  await expect(panel.locator('.chart-line')).toHaveCount(5)
})
