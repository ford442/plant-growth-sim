/**
 * Screenshot baselines: a new session, a fixed number of steps, then the 3D view (no HTML over
 * it, so no fonts). The simulation is deterministic per step count; the tolerance is for the
 * rasteriser. Re-record with `npx playwright test visual --update-snapshots` on Linux.
 */
import { MODES, capture, expect, openLab, selectView, test, waitForIdle } from './fixtures'

const VIEWS: [mode: string, scale: string][] = [
  ['plant', 'macro'],
  ['plant', 'architecture'],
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
    await selectView(page, mode, scale)
    await page.evaluate((seconds) => window.__lab!.run(seconds), RUN)
    await waitForIdle(page)
    expect(await capture(page)).toMatchSnapshot(`${id}-${scale}.png`, { maxDiffPixelRatio: 0.03, threshold: 0.25 })
  })
}
