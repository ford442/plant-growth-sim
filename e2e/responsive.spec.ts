/**
 * The app on a phone and a tablet (the `phone` and `tablet` projects): every mode × scale fits the
 * screen with the 3D view as its largest part and every control under a thumb, and a lesson and a
 * share link work by touch.
 */
import type { Locator, Page } from '@playwright/test'
import { MODES, VIEWPORTS, capture, contrast, expect, openLab, selectView, test, waitForIdle } from './fixtures'

/**
 * What sticks out of the screen sideways. `scrollWidth` alone cannot tell: `html`, `body` and
 * `#root` clip, so a broken layout leaves the document exactly as wide as the screen.
 */
const overflowing = (page: Page) =>
  page.evaluate(() => {
    const width = window.innerWidth
    const bad: string[] = []
    if (document.documentElement.scrollWidth > width) bad.push('the document scrolls')
    // not the insides of the two strips that scroll on purpose, nor the 3D captions their wrapper clips
    const exempt = '.scale-tabs *, .species-selector *, .viewport > div:has(canvas) *, .sr-only, .skip-link, svg *'
    for (const el of document.querySelectorAll<HTMLElement>('.app, .app *')) {
      if (el.matches(exempt)) continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 || (r.left >= -0.5 && r.right <= width + 0.5)) continue
      bad.push(`<${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}"> spans ${Math.round(r.left)}…${Math.round(r.right)}`)
    }
    const sheet = document.querySelector('.sidebar')!
    if (sheet.scrollWidth > sheet.clientWidth) bad.push('the sidebar scrolls sideways')
    return bad
  })

/**
 * The controls a finger could not use: too small, or not the thing at their own centre once
 * scrolled to (covered, or off a part of the page that does not scroll).
 */
const unreachable = (page: Page) =>
  page.evaluate(() => {
    const bad: string[] = []
    const controls = '.app :is(button, select, summary, a[href], label.toggle, label.soil-toggle, input:not([type=file], [type=checkbox], [type=radio]))'
    for (const el of document.querySelectorAll<HTMLElement>(controls)) {
      if (el.matches('.skip-link') || el.getBoundingClientRect().width === 0) continue
      el.scrollIntoView({ block: 'center', inline: 'center' })
      const r = el.getBoundingClientRect()
      const name = `${el.tagName.toLowerCase()} “${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}”`
      // a word in running text, the mode buttons inside their frame, and everything else
      const least = el.matches('.term-word') ? 24 : el.matches('.mode-btn') ? 40 : 44
      if (r.height < least - 0.5 || r.width < 24) bad.push(`${name} is ${Math.round(r.width)}×${Math.round(r.height)}`)
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      if (!hit || !el.contains(hit)) bad.push(`${name} is under ${hit?.getAttribute('class') ?? 'nothing'}`)
      // `scrollIntoView` also moves boxes a person cannot scroll: that is not reaching it
      for (const fixed of document.querySelectorAll('#root, .app, .header, .main, .viewport')) {
        if (fixed.scrollTop !== 0 || fixed.scrollLeft !== 0) {
          bad.push(`${name} is only there by scrolling ${fixed.getAttribute('class') ?? fixed.id}`)
          fixed.scrollTo(0, 0)
        }
      }
    }
    return bad
  })

/** The 3D view takes the full width, a large share of the height, and more room than the sidebar. */
async function expectDominantCanvas(page: Page): Promise<void> {
  const screen = page.viewportSize()!
  const canvas = (await page.locator('.viewport canvas').boundingBox())!
  const sidebar = (await page.locator('.sidebar').boundingBox())!
  expect(canvas.width).toBeGreaterThanOrEqual(screen.width - 1)
  expect(canvas.height).toBeGreaterThanOrEqual(screen.height * 0.4)
  expect(canvas.height).toBeGreaterThan(sidebar.height)
}

async function expectOnScreen(page: Page, locator: Locator): Promise<void> {
  const screen = page.viewportSize()!
  const box = (await locator.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(screen.width)
  expect(box.y + box.height).toBeLessThanOrEqual(screen.height)
}

for (const mode of MODES) {
  for (const scale of Object.keys(mode.scales)) {
    test(`${mode.id} / ${scale} fits`, async ({ page }) => {
      await openLab(page)
      await selectView(page, mode, scale)
      await page.evaluate(() => window.__lab!.run(2))
      await waitForIdle(page)

      await expect.poll(() => contrast(page), { message: 'the canvas is blank' }).toBeGreaterThan(1)
      await expectDominantCanvas(page)
      expect(await overflowing(page)).toEqual([])
      expect(await unreachable(page)).toEqual([])
    })
  }
}

test('the canvas draws no more pixels than the quality tier allows', async ({ page }) => {
  const pixelsPerCssPixel = () => page.locator('.viewport canvas').evaluate((c: HTMLCanvasElement) => c.width / c.clientWidth)
  // both screens have more than 1.5 device pixels to the CSS pixel
  for (const [quality, dpr] of [['high', 1.5], ['low', 1]] as const) {
    await openLab(page, 'classic', quality)
    await expect.poll(pixelsPerCssPixel).toBeCloseTo(dpr, 1)
  }
})

test('sliders move under a thumb', async ({ page }) => {
  await openLab(page)
  /** A tap near the top edge of the target, well off the 4 px track, three quarters along. */
  const tap = async (slider: Locator) => {
    await slider.scrollIntoViewIfNeeded()
    const box = (await slider.boundingBox())!
    const before = await slider.inputValue()
    await slider.tap({ position: { x: box.width * 0.75, y: 5 } })
    await expect(slider).not.toHaveValue(before)
  }
  // a new session has a climate; the weather sliders come with setting it by hand
  await page.locator('[data-lesson="manual"]').tap()
  await tap(page.getByRole('slider', { name: 'Temperature' }))
  await selectView(page, MODES[1]!, 'cut')
  await tap(page.getByRole('slider', { name: 'Tilt from the c-axis' }))
  await tap(page.getByRole('slider', { name: 'Pavilion angle' }))
})

test('a definition and the sheets stay on screen', async ({ page }) => {
  await openLab(page)
  const word = page.locator('.term-word').first()
  // once at the top of the sheet and once at its foot, where the popover has to open upwards
  for (const block of ['start', 'end'] as const) {
    await word.evaluate((el, to) => el.scrollIntoView({ block: to }), block)
    await word.tap()
    const tip = page.getByRole('tooltip').filter({ visible: true })
    await expect(tip).toBeVisible()
    await expectOnScreen(page, tip)
    await page.locator('.logo-icon').tap()
    await expect(tip).toHaveCount(0)
  }
  for (const button of ['Keys & colours', 'References']) {
    await page.getByRole('button', { name: button }).tap()
    const sheet = page.getByRole('dialog').filter({ visible: true })
    await expectOnScreen(page, sheet)
    await sheet.getByRole('button', { name: 'Close' }).tap()
    await expect(sheet).toHaveCount(0)
  }
})

test('turned on its side, each mode still fits', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'a tablet on its side is a desktop layout')
  const { width, height } = VIEWPORTS.phone.viewport
  await page.setViewportSize({ width: height, height: width })
  await openLab(page)
  for (const mode of MODES) {
    await selectView(page, mode, Object.keys(mode.scales)[0]!)
    expect(await overflowing(page)).toEqual([])
    const canvas = (await page.locator('.viewport canvas').boundingBox())!
    expect(canvas.width).toBeGreaterThan(height * 0.6)
    expect(canvas.height).toBeGreaterThan(width * 0.5)
  }
})

test('the garden tools by touch: a tap acts, a long press shows, one finger still turns the view', async ({ page }) => {
  await openLab(page, 'classic', 'low')
  await selectView(page, MODES[0]!, 'macro')
  const plants = page.locator('.bed-row')
  const undo = page.locator('[data-lesson="tool-undo"]')
  const canvas = page.locator('.viewport canvas')
  await page.locator('[data-lesson="tool-plant"]').tap()
  // the bare ground between two plants of the back row
  const box = (await canvas.boundingBox())!
  const spot = { x: box.width * 0.61, y: box.height * 0.41 }
  const [x, y] = [box.x + spot.x, box.y + spot.y]
  const finger = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', dx = 0) =>
    finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: x + dx, y }] })

  // one finger turns the view, and sows nothing
  await waitForIdle(page)
  const before = await capture(page)
  await touch('touchStart')
  for (const dx of [20, 50, 90]) await touch('touchMove', dx)
  await touch('touchEnd')
  await waitForIdle(page)
  expect((await capture(page)).equals(before), 'the view did not turn').toBe(false)
  await expect(plants).toHaveCount(6)

  // a long press says what a tap would do, and does nothing
  await touch('touchStart')
  await expect(page.locator('.tool-card')).toBeVisible()
  await touch('touchEnd')
  await expect(page.locator('.tool-card')).toHaveCount(0)
  await expect(plants).toHaveCount(6)
  await expect(undo).toBeDisabled()

  await canvas.tap({ position: spot })
  await expect(plants).toHaveCount(7)
  await expect(undo).toHaveAttribute('title', /Undo the sowing/)

  // a held can pours until the finger is off
  await page.locator('[data-lesson="tool-water"]').tap()
  await touch('touchStart')
  await expect(page.locator('.tool-said')).toHaveText('Watered.')
  await page.evaluate(() => window.__lab!.run(1))
  await touch('touchEnd')
  await expect(undo).toHaveAttribute('title', /Undo the watering: back to day 0/)
  await undo.tap()
  await expect(undo).toHaveAttribute('title', /Undo the sowing/)
  expect(await page.evaluate(() => window.__lab!.steps())).toBe(0)

  await page.locator('[data-lesson="tool-fell"]').tap()
  await canvas.tap({ position: spot })
  await expect(plants).toHaveCount(6)
  expect(await overflowing(page)).toEqual([])
})

test('“Liebig’s barrel” can be finished by touch', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'the phone layout is the tight one')
  test.setTimeout(240_000)
  await page.goto('/?fresh&quality=low')
  await expect(page.locator('canvas')).toBeVisible()
  await page.locator('[data-lesson-start="liebig"]').tap()

  const card = page.locator('.lesson-card')
  const spot = page.locator('.lesson-spot')
  for (let step = 1; step <= 9; step++) {
    await expect(card.locator('.lesson-progress')).toContainText(`Step ${step} of 9`)
    await expectOnScreen(page, card)
    const doIt = card.locator('[data-lesson-do]')
    if (await doIt.count()) await doIt.tap()
    // "Next" or "Finish" rather than "Skip": the step was really reached
    await expect(card.locator('[data-lesson-next]')).toHaveText(/^(Next|Finish)$/, { timeout: 90_000 })
    const showMe = card.getByRole('button', { name: 'Show me' })
    if (await showMe.count()) {
      await showMe.tap()
      // the control it is about is ringed, on screen, and not behind the card
      await expect(spot).toBeVisible()
      await expectOnScreen(page, spot)
      await expect.poll(async () => (await spot.boundingBox())!.y - ((await card.boundingBox())!.y + (await card.boundingBox())!.height)).toBeGreaterThan(0)
    }
    await card.locator('[data-lesson-next]').tap()
  }
  await expect(card).toContainText('Lesson over')
  expect(await overflowing(page)).toEqual([])
})

test('a share link made on a phone opens on one', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'phone', 'the phone layout is the tight one')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/?fresh&quality=low')
  await expect(page.locator('canvas')).toBeVisible()

  // make the bed recognisably this visitor's: another species, grown a while
  await page.locator('.species-btn', { hasText: 'Oak' }).tap()
  const age = (p: Page) => p.locator('.stat', { hasText: /^Age/ }).locator('.stat-value').innerText()
  await expect.poll(async () => parseFloat(await age(page))).toBeGreaterThan(1)
  await page.getByRole('button', { name: '⏸ Pause' }).tap()
  await page.getByRole('button', { name: '🔗 Share' }).tap()
  await expect(page.locator('.toast')).toContainText('Share link copied')
  await expectOnScreen(page, page.locator('.toast'))
  const url = await page.evaluate(() => navigator.clipboard.readText())
  expect(url).toContain('?s=')
  const shared = await age(page)

  // the friend: nothing saved of their own, so whatever shows came from the link
  await page.close()
  const friend = await context.newPage()
  await friend.addInitScript(() => localStorage.clear())
  await friend.goto(url)
  await expect(friend.locator('.toast')).toContainText('Opened a shared')
  await expect(friend.locator('.species-btn.active')).toContainText('Oak')
  await expect.poll(() => age(friend)).toBe(shared)
  expect(await overflowing(friend)).toEqual([])
})
