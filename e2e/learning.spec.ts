/** The learning layer in a browser: a whole lesson by keyboard, and the shortcuts around it. */
import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'

/** Press Tab until the focused element matches `selector`: what a keyboard user does. */
async function tabTo(page: Page, selector: string): Promise<void> {
  for (let i = 0; i < 150; i++) {
    if (await page.evaluate((s) => document.activeElement?.matches(s) ?? false, selector)) return
    await page.keyboard.press('Tab')
  }
  throw new Error(`Tab never reached ${selector}`)
}

test('“Liebig’s barrel” can be finished with the keyboard alone', async ({ page }) => {
  test.setTimeout(240_000)
  await page.goto('/?fresh&quality=low')
  await expect(page.locator('canvas')).toBeVisible()
  await tabTo(page, '[data-lesson-start="liebig"]')
  await page.keyboard.press('Enter')

  const card = page.locator('.lesson-card')
  await expect(card).toBeVisible()
  for (let step = 1; step <= 9; step++) {
    await expect(card.locator('.lesson-progress')).toContainText(`Step ${step} of 9`)
    // the card takes focus on each step, so its buttons are a few Tabs away
    await expect(card.locator('h2')).toBeFocused()
    const doIt = card.locator('[data-lesson-do]')
    if (await doIt.count()) {
      await tabTo(page, '[data-lesson-do]')
      await page.keyboard.press('Enter')
    }
    // "Next" or "Finish" rather than "Skip": the step was really reached
    await expect(card.locator('[data-lesson-next]')).toHaveText(/^(Next|Finish)$/, { timeout: 90_000 })
    await tabTo(page, '[data-lesson-next]')
    await page.keyboard.press('Enter')
  }
  await expect(card).toContainText('Lesson over')
})

test('shortcuts, the cheat sheet, a definition and “Why?”', async ({ page }) => {
  await page.goto('/?fresh')
  await expect(page.locator('canvas')).toBeVisible()
  await expect(page.locator('canvas')).toHaveAttribute('aria-label', /.+/)

  const playing = () => page.getByRole('button', { name: /^(▶ Play|⏸ Pause)$/ }).innerText()
  const before = await playing()
  await page.keyboard.press(' ')
  await expect.poll(playing).not.toBe(before)

  await page.keyboard.press('3')
  await expect(page.locator('.scale-tabs button[aria-pressed="true"]')).toContainText('Architecture')

  await page.keyboard.press('?')
  const sheet = page.getByRole('dialog', { name: 'Keyboard and display' })
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()

  await page.getByRole('button', { name: 'Limiting', exact: true }).focus()
  await expect(page.getByRole('tooltip').filter({ hasText: 'Liebig' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Why?' }).click()
  await expect(page.locator('.why-answer p').first()).not.toBeEmpty()

  await page.getByRole('button', { name: 'References' }).click()
  await expect(page.getByRole('dialog', { name: 'References for this screen' })).toContainText('Liebig')
})
