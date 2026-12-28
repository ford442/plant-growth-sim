import { defineConfig } from '@playwright/test'
import { VIEWPORTS } from './e2e/viewports'

const PORT = 4173

/**
 * `E2E_BASE_URL=https://…` runs the tests against a site that is already up, in place of building
 * and serving one here: the deploy's own check (`ci.yml`). The specs it runs load the app by a
 * relative address (`./?…`), so the site may live under a path.
 */
const LIVE = process.env['E2E_BASE_URL']?.replace(/\/?$/, '/')

/**
 * `E2E_PREBUILT=1` serves the `dist/` that is there instead of building one: CI builds once and
 * every shard tests, and `deploy` publishes, that same build.
 */
const PREBUILT = !!process.env['E2E_PREBUILT']

/** `responsive.spec.ts` is about small screens: it runs on those, and nothing else does. */
const SMALL_SCREENS = /responsive\.spec\.ts/

/** Browser smoke, network and screenshot tests against the production build (`npm run e2e`). */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // software GL is all CPU
  ...(process.env['CI'] ? { workers: 2 } : {}),
  forbidOnly: !!process.env['CI'],
  // a net, not a fix: a test that passes only on retry is reported as flaky, and that is a bug report
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  // baselines are taken and compared on Linux only, so no platform in the name
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  use: {
    baseURL: LIVE ?? `http://localhost:${PORT}`,
    // the offline cache would answer for the server and hide what a load fetches; offline.spec.ts allows it
    serviceWorkers: 'block',
    trace: process.env['CI'] ? 'retain-on-failure' : 'off',
    // the same software rasteriser everywhere, with or without a GPU
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  projects: [
    { name: 'desktop', testIgnore: SMALL_SCREENS, use: VIEWPORTS.desktop },
    { name: 'phone', testMatch: SMALL_SCREENS, use: VIEWPORTS.phone },
    { name: 'tablet', testMatch: SMALL_SCREENS, use: VIEWPORTS.tablet },
  ],
  ...(LIVE
    ? {}
    : {
        webServer: {
          // otherwise always a fresh build: a test of a stale dist/ would pass for the wrong reason
          command: `${PREBUILT ? '' : 'npm run build && '}npm run preview -- --port ${PORT} --strictPort`,
          url: `http://localhost:${PORT}`,
          reuseExistingServer: false,
          timeout: 180_000,
          env: { BROWSER: 'none' },
        },
      }),
})
