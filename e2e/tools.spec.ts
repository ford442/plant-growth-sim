/** The garden tools (issue #104) with a mouse and with the keys. By touch: `responsive.spec.ts`. */
import type { Page } from '@playwright/test'
import { MODES, expect, openLab, pinViewport, selectView, test } from './fixtures'

/** Places in the pinned view as Macro opens, in pixels of the canvas. */
const SUNFLOWER = { x: 489, y: 358 }
const BARE_GROUND = { x: 608, y: 460 }
const SKY = { x: 200, y: 120 }

const plants = (page: Page) => page.locator('.bed-row')
const tool = (page: Page, id: string) => page.locator(`[data-lesson="tool-${id}"]`)
const card = (page: Page) => page.locator('.tool-card')
const said = (page: Page) => page.locator('.tool-said')

async function openBed(page: Page, scale = 'macro'): Promise<{ at: (p: { x: number; y: number }) => [number, number] }> {
  await openLab(page, 'classic', 'low')
  await selectView(page, MODES[0]!, scale)
  await expect(page.locator('.tools')).toBeVisible()
  await pinViewport(page)
  const box = (await page.locator('.viewport canvas').boundingBox())!
  return { at: ({ x, y }) => [box.x + x, box.y + y] }
}

/** Press at one place, wander off by `by` pixels and come back before letting go. */
async function drag(page: Page, from: [number, number], by: number): Promise<void> {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(from[0] + by, from[1] + by / 2, { steps: 4 })
  await page.mouse.move(...from, { steps: 4 })
  await page.mouse.up()
}

test('look, plant, fell and undo with a mouse; a drag only turns the camera', async ({ page }) => {
  const { at } = await openBed(page)
  await expect(plants(page)).toHaveCount(6)

  // Look: hovering names the plant, a click follows it
  await page.mouse.move(...at(SUNFLOWER))
  await expect(card(page)).toContainText('Sunflower')
  await expect(card(page)).toContainText('0.15 m')
  await page.mouse.move(...at(SKY))
  await expect(card(page)).toHaveCount(0)

  // Plant: red and refused at a stem, sown on bare ground, and never at the end of a drag
  await page.keyboard.press('p')
  await expect(tool(page, 'plant')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.tool-species').getByRole('button', { name: 'Oak' }).click()
  await page.mouse.move(...at(SUNFLOWER))
  await expect(card(page)).toContainText('Too close to a stem')
  await page.mouse.click(...at(SUNFLOWER))
  await expect(said(page)).toHaveText('Too close to a stem')
  await drag(page, at(BARE_GROUND), 60)
  await expect(plants(page)).toHaveCount(6)
  await page.mouse.move(...at(BARE_GROUND))
  await expect(card(page)).toContainText('Grown: roots')
  await page.mouse.click(...at(BARE_GROUND))
  await expect(plants(page)).toHaveCount(7)
  await expect(said(page)).toHaveText('Sowed: oak.')

  // Look at it: it is where it was put
  await page.keyboard.press('l')
  await page.mouse.click(...at(BARE_GROUND))
  await expect(said(page)).toHaveText('Following: oak.')
  await expect(page.locator('.species-btn.active')).toContainText('Oak')

  // Fell: the same rules
  await tool(page, 'fell').click()
  await drag(page, at(SUNFLOWER), 60)
  await expect(plants(page)).toHaveCount(7)
  await page.mouse.move(...at(SUNFLOWER))
  await expect(card(page)).toContainText('Fell this sunflower?')
  await page.mouse.click(...at(SUNFLOWER))
  await expect(plants(page)).toHaveCount(6)
  await expect(said(page)).toHaveText('Felled: sunflower.')

  // Undo goes back one action at a time, with the days in between
  await page.evaluate(() => window.__lab!.run(3))
  await expect(tool(page, 'undo')).toHaveAttribute('title', /Undo the felling: back to day 0/)
  await tool(page, 'undo').click()
  await expect(plants(page)).toHaveCount(7)
  expect(await page.evaluate(() => window.__lab!.steps())).toBe(0)
  await page.keyboard.press('u')
  await expect(plants(page)).toHaveCount(6)
  await expect(tool(page, 'undo')).toBeDisabled()
})

test('everything the tools do can be done from the bed list with the keys', async ({ page }) => {
  await openBed(page)
  const press = async (name: RegExp) => {
    await page.getByRole('button', { name }).focus()
    await page.keyboard.press('Enter')
  }
  await page.getByRole('combobox', { name: 'What to sow' }).selectOption('fern')
  await press(/Sow beside it/)
  await expect(plants(page)).toHaveCount(7)
  await expect(said(page)).toHaveText('Sowed: fern.')
  await press(/Water it/)
  await expect(tool(page, 'undo')).toHaveAttribute('title', /Undo the watering/)
  await plants(page).nth(2).focus()
  await page.keyboard.press('Enter')
  await press(/Fell it/)
  await expect(plants(page)).toHaveCount(6)
  for (const action of ['the felling', 'the watering', 'the sowing']) {
    await expect(tool(page, 'undo')).toHaveAttribute('title', new RegExp(action))
    await page.keyboard.press('u')
  }
  await expect(plants(page)).toHaveCount(6)
  await expect(tool(page, 'undo')).toBeDisabled()
  // a letter typed at a list of species picks from it, and takes up no tool
  await page.getByRole('combobox', { name: 'What to sow' }).focus()
  await page.keyboard.press('w')
  await expect(tool(page, 'look')).toHaveAttribute('aria-pressed', 'true')
})

test('the gardening lesson, done by hand', async ({ page }) => {
  await openLab(page, 'classic', 'low')
  await page.locator('[data-lesson-start="gardener"]').click()
  await expect(page.locator('.tools')).toBeVisible()
  await pinViewport(page)
  const next = page.locator('[data-lesson-next]')
  const box = (await page.locator('.viewport canvas').boundingBox())!
  // at the sunflower's foot in the garden view
  const foot: [number, number] = [box.x + 470, box.y + 332]

  await page.evaluate(() => window.__lab!.run(34))
  await expect(next).toHaveText('Next')
  await next.click()
  await expect(next).toHaveText('Skip')
  await tool(page, 'water').click()
  await page.mouse.move(...foot)
  await page.mouse.down()
  await expect(said(page)).toHaveText('Watered.')
  await page.evaluate(() => window.__lab!.run(1.2)) // the can stays tilted while the days go by
  await page.mouse.up()
  await expect(next).toHaveText('Next')
  await next.click()

  await tool(page, 'plant').click()
  await page.mouse.click(box.x + 540, box.y + 430)
  await expect(plants(page)).toHaveCount(7)
  await next.click()

  await expect(next).toHaveText('Skip')
  await tool(page, 'fell').click()
  await page.mouse.click(box.x + 540, box.y + 430)
  await expect(plants(page)).toHaveCount(6)
  await expect(next).toHaveText('Next')
  await next.click()

  await expect(next).toHaveText('Skip')
  await tool(page, 'undo').click()
  await expect(plants(page)).toHaveCount(7)
  await expect(next).toHaveText('Next')
})

test('with the plants in the worker: sown, watered, felled and undone while they grow', async ({ page }) => {
  await page.goto('/?fresh&quality=low')
  await expect(page.getByTestId('sim-status')).toHaveAttribute('data-where', 'worker')
  await selectView(page, MODES[0]!, 'garden')
  await page.getByRole('button', { name: /Sow beside it/ }).click()
  await expect(plants(page)).toHaveCount(7)
  await page.getByRole('button', { name: /Water it/ }).click()
  await expect(tool(page, 'undo')).toHaveAttribute('title', /Undo the watering/)
  await page.getByRole('button', { name: /Fell it/ }).click()
  await expect(plants(page)).toHaveCount(6)
  for (const [undoes, left] of [['felling', 7], ['watering', 7], ['sowing', 6]] as const) {
    await expect(tool(page, 'undo')).toHaveAttribute('title', new RegExp(undoes))
    await page.keyboard.press('u')
    await expect(plants(page)).toHaveCount(left)
  }
  await expect(tool(page, 'undo')).toBeDisabled()
})

test('the palette is whole in a low or narrow window', async ({ page }) => {
  await openLab(page, 'classic', 'low')
  await selectView(page, MODES[0]!, 'macro')
  await tool(page, 'plant').click() // with the species to sow, and what the tool says
  for (const [width, height] of [[1280, 800], [1280, 560], [1280, 480], [820, 820], [700, 790], [700, 600], [620, 480]] as const) {
    await page.setViewportSize({ width, height })
    const cut = () =>
      page.evaluate(() => {
        const view = document.querySelector('.viewport')!.getBoundingClientRect()
        const dial = document.querySelector('.season-hud')!.getBoundingClientRect()
        return [...document.querySelectorAll('.tools .tool')].flatMap((el) => {
          const r = el.getBoundingClientRect()
          const out = r.left < view.left || r.right > view.right || r.top < view.top || r.bottom > view.bottom
          const under = r.left < dial.right && r.right > dial.left && r.top < dial.bottom && r.bottom > dial.top
          return out || under ? [`${el.textContent} ${out ? 'is cut off' : 'is under the season'}: ${Math.round(r.top)}–${Math.round(r.bottom)} of ${Math.round(view.top)}–${Math.round(view.bottom)}`] : []
        })
      })
    await expect.poll(cut, { message: `at ${width} × ${height}` }).toEqual([])
  }
})
