/**
 * Screenshot baselines: a new session, a fixed number of steps, then the 3D view (no HTML over
 * it, so no fonts), at a pinned size. The simulation is deterministic per step count; the
 * tolerance is for the rasteriser. Re-record with `npx playwright test visual --update-snapshots=all` on Linux
 * (without `=all` a picture inside the tolerance keeps its old file).
 */
import { MODES, capture, expect, openLab, pinViewport, selectView, test, waitForIdle } from './fixtures'

const VIEWS: [mode: string, scale: string][] = [
  ['plant', 'macro'],
  ['plant', 'garden'],
  ['plant', 'architecture'],
  ['plant', 'leaf'],
  ['plant', 'cellular'],
  ['plant', 'roots'],
  ['gem', 'formation'],
  ['gem', 'crystal'],
  ['gem', 'cut'],
  ['gem', 'lattice'],
  ['parasite', 'slice'],
  ['parasite', 'sandbox'],
]

/** Seconds at 1 day/s. */
const RUN = 20

test.skip(process.platform !== 'linux', 'baselines are recorded on Linux')

for (const [id, scale] of VIEWS) {
  test(`${id} / ${scale} looks as it did`, async ({ page }) => {
    const mode = MODES.find((m) => m.id === id)!
    await openLab(page)
    await pinViewport(page)
    await selectView(page, mode, scale)
    await page.evaluate((seconds) => window.__lab!.run(seconds), RUN)
    await waitForIdle(page)
    expect(await capture(page)).toMatchSnapshot(`${id}-${scale}.png`, { maxDiffPixelRatio: 0.03, threshold: 0.25 })
  })
}

/**
 * The Field view is the one baseline that needs setting up: the behavioural
 * layer is off by default (and must stay off), so the loop above would only ever
 * photograph bare ground. This turns it on first, which restarts the run, and
 * then photographs an arena with animals and a marked territory in it.
 */
test('parasite / field looks as it did, with the arena running', async ({ page }) => {
  const mode = MODES.find((m) => m.id === 'parasite')!
  await openLab(page)
  await pinViewport(page)
  await selectView(page, mode, 'field')
  await page.locator('.field-panel').getByRole('checkbox', { name: 'Behavioural layer' }).check()
  // Enabling the layer restarts the run *and resumes the clock*, so pause again
  // before measuring: this suite's contract is that `run` supplies every step.
  // A frame or two can slip through first, but the arena settles only every
  // 0.25 lesion-hours — far more than those frames buy — so the state `run`
  // starts from is still the arena's first settle.
  await page.getByRole('button', { name: '⏸ Pause' }).click()
  await page.evaluate((seconds) => window.__lab!.run(seconds), RUN)
  await waitForIdle(page)
  expect(await capture(page)).toMatchSnapshot('parasite-field.png', { maxDiffPixelRatio: 0.03, threshold: 0.25 })
})
