/** Gem mode's Cut view: the bench works on a grown stone, and every material shows the same stone. */
import type { Page } from '@playwright/test'
import { MODES, capture, contrast, expect, openLab, selectView, test, waitForIdle } from './fixtures'

const GEM = MODES.find((m) => m.id === 'gem')!

async function openBench(page: Page, gemstone: string, renderer: 'classic' | 'webgpu' = 'classic', quality: 'low' | 'high' = 'high') {
  await openLab(page, renderer, quality)
  await selectView(page, GEM, 'cut')
  await page.locator('.species-btn', { hasText: gemstone }).click()
  await page.evaluate(() => window.__lab!.run(20))
}

for (const gemstone of ['Diamond', 'Ruby', 'Emerald']) {
  test(`a grown ${gemstone.toLowerCase()} is cut, turned and graded`, async ({ page }) => {
    await openBench(page, gemstone, 'classic', 'low')
    const card = page.getByTestId('grading-card')
    const yields: string[] = []
    // the light is traced a moment after the stone changes; grade nothing before it has been
    const measured = () => expect(card).toHaveAttribute('data-measured', 'true')
    for (const cut of ['Round brilliant', 'Oval', 'Emerald cut']) {
      await page.getByRole('button', { name: cut, exact: true }).click()
      await expect(card).toContainText(cut)
      await measured()
      await expect(card).toContainText('Excellent') // standard proportions
      yields.push(await page.getByTestId('cut-yield').innerText())
    }
    expect(new Set(yields).size).toBe(3)

    const best = await card.innerText()
    await page.getByLabel('Tilt from the c-axis').fill('48')
    await expect(page.getByTestId('cut-yield')).not.toHaveText(yields[2]!)
    await page.getByRole('button', { name: 'Best orientation' }).click()
    await expect.poll(() => card.innerText()).toBe(best)

    // a shallow pavilion leaks: below Excellent in all three materials (a steep one is not)
    await page.getByLabel('Pavilion angle').fill('30')
    await expect(card).toHaveAttribute('data-pavilion', '30')
    await measured()
    await expect(card).not.toContainText('Excellent')

    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export GLB' }).click()
    expect((await download).suggestedFilename()).toMatch(/^\w+-emerald-[\d.]+ct\.glb$/)
  })
}

/** Mean colour of the middle of the picture, which the finished stone fills. */
async function middleColour(page: Page): Promise<number[]> {
  const url = `data:image/png;base64,${(await capture(page)).toString('base64')}`
  return page.evaluate(async (source) => {
    const image = await createImageBitmap(await (await fetch(source)).blob())
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const size = Math.round(image.height * 0.14)
    const { data } = context.getImageData((image.width - size) >> 1, (image.height - size) >> 1, size, size)
    const sum = [0, 0, 0]
    for (let i = 0; i < data.length; i++) if (i % 4 < 3) sum[i % 4]! += data[i]!
    return sum.map((v) => v / (data.length / 4))
  }, url)
}

test('the classic and the TSL material show a stone in the same colour', async ({ browser }) => {
  const [classic, node] = await Promise.all(
    (['classic', 'webgpu'] as const).map(async (renderer) => {
      const page = await browser.newPage()
      await openBench(page, 'Topaz', renderer, 'low') // low: the physical material, not the traced one
      await page.getByRole('button', { name: 'Oval', exact: true }).click()
      await page.getByRole('button', { name: 'Finished stone' }).click()
      await waitForIdle(page)
      expect(await contrast(page)).toBeGreaterThan(5)
      const colour = await middleColour(page)
      await page.close()
      return colour
    }),
  )
  classic!.forEach((v, i) => expect(Math.abs(v - node![i]!), `channel ${i}: ${classic} / ${node}`).toBeLessThan(26))
})
