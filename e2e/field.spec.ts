/**
 * The Field view with the behavioural layer actually running (issue #76).
 *
 * The smoke suite covers every mode × scale, but it runs with the layer off —
 * which is the default and must stay cheap — so it only proves the arena's
 * ground draws. These tests turn the layer on from its own panel and check the
 * things that only matter when it is: that the arena fills, that the loop closes
 * without anyone pressing a passage button, and that the sidebar is honest about
 * the evidence.
 */
import { contrast, expect, MODES, openLab, selectView, test } from './fixtures'

const parasite = MODES.find((m) => m.id === 'parasite')!

/** The arena's own switch, in the Field panel. */
const layerToggle = (page: import('@playwright/test').Page) =>
  page.locator('.field-panel').getByRole('checkbox', { name: 'Behavioural layer' })

test('the field fills with rodents and cats once the layer is on', async ({ page }) => {
  await openLab(page)
  await selectView(page, parasite, 'field')

  // off by default, and the panel says so
  const toggle = layerToggle(page)
  await expect(toggle).not.toBeChecked()
  await expect(page.locator('.field-panel')).toContainText('off costs nothing')

  const empty = await contrast(page)
  await toggle.check()
  await page.evaluate(() => window.__lab!.run(4))

  // something is on the ground now, and the HUD is reading the carrier
  await expect.poll(() => contrast(page)).toBeGreaterThan(empty)
  await expect(page.locator('.field-hud')).toContainText('Cat-odour aversion')
  await expect(page.locator('.field-panel')).toContainText('alive')
})

/**
 * What this can and cannot assert. The *win* is pinned where it is deterministic
 * — `behaviour.test.ts` and `golden.test.ts` run seed 42 and hold both the hour
 * of first predation and the felid-gut passage. The page runs its own seed, and
 * a run can legitimately end the other way (a cat takes the carrier while its
 * cysts are still young, or after IRG has stripped them). So what is checked
 * here is the *mechanism*: aversion falls, a cat takes the carrier, and no
 * passage button was ever offered, let alone pressed.
 */
test('the carrier is carried to a cat with no passage button pressed', async ({ page }) => {
  await openLab(page)
  await selectView(page, parasite, 'field')

  // Picking the objective is the real path: it forces the layer on and restarts
  // the run, exactly as the campaign's third stage does.
  await page.locator('.objective-select').selectOption({ label: 'Fatal attraction' })
  await expect(layerToggle(page)).toBeChecked()

  // Push the stress that opens BFD1, so there is a chronic burden to change the
  // carrier's behaviour. Everything after this is the simulation's own doing.
  // Target the lever by name: the first range input on the page is the shared
  // speed slider in SimControls, and `__lab.run` overrides speed anyway, so
  // moving that one would be a no-op dressed up as a stress push.
  // (The lever's label is not wired to its input, so it is scoped by its row.)
  const alkaline = page.locator('.control', { hasText: 'Alkaline shift' }).locator('input[type=range]')
  await expect(alkaline).toHaveCount(1)
  await alkaline.fill('0.8')
  await alkaline.dispatchEvent('input')

  // Predation lands around simulated day 6–9. `run` advances 1 day/s of plant
  // time, which is 1.8 lesion-hours a second here, so ~160 s of it covers that.
  const log = page.locator('.event-log')
  for (let i = 0; i < 8; i++) {
    await page.evaluate(() => window.__lab!.run(20))
    if (((await log.textContent()) ?? '').includes('cat caught the host')) break
  }

  // A cat took the carrier, and the only thing the player did was move a slider.
  await expect(log).toContainText('cat caught the host')
  expect(await page.locator('.passage-btn').count()).toBe(0)

  // and it happened because the aversion had gone, not at full vigilance
  const hud = (await page.locator('.field-hud').textContent()) ?? ''
  const aversion = Number(/aversion[^\d-]*(-?[\d.]+)/i.exec(hud)?.[1] ?? '1')
  expect(aversion).toBeLessThan(1)
})

test('the panel says which numbers are measured and which are not', async ({ page }) => {
  await openLab(page)
  await selectView(page, parasite, 'field')
  await layerToggle(page).check()

  const panel = page.locator('.field-panel')
  // the citation, the honest caveat, and the explicit scope limit
  await expect(panel).toContainText('Berdoy')
  await expect(panel).toContainText('mechanism is not settled')
  await expect(panel).toContainText('contested')
  await expect(panel).toContainText('there are no people in this arena')
})

test('the campaign screen shows a briefing and locked later stages', async ({ page }) => {
  await openLab(page)
  await selectView(page, parasite, 'field')

  const campaign = page.locator('.campaign-panel')
  await expect(campaign).toContainText('Stage 1 of')
  await expect(campaign).toContainText('Quiet tenant')
  // a later stage is there but not yet reachable
  await expect(campaign.locator('.chip.locked').first()).toBeVisible()
  await expect(campaign.locator('.chip.current')).toHaveCount(1)
})
