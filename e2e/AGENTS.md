# AGENTS.md — browser tests and publishing (`e2e/`)

Playwright against a production build. The root `AGENTS.md` applies too.

## Browser tests

Browser tests (`e2e/`, Playwright against a fresh production build, software GL):
```bash
npm run e2e
```
CI runs them once per pull request push, in four shards, against the `dist/` of its `build` job (`E2E_PREBUILT=1` serves the `dist/` that is there instead of building), which holds the C++ kernel. Keep a test to one or two page loads: four take a slow machine past the time limit. There are three Playwright projects: `desktop`, and `phone` (390 × 844, 3×, touch) and `tablet` (768 × 1024) from `e2e/viewports.ts`, which run only `responsive.spec.ts`: every mode × scale in `MODES` has no sideways overflow, a canvas that is the largest part of the screen and controls a finger can reach, and on the phone a lesson and a share link work by touch. `smoke.spec.ts` covers every mode × scale × renderer (no console error, a canvas that is not blank, the expected backend); `wasm.spec.ts` loads `?soil=wasm` and steps the garden in the worker (skipped locally when the kernel is not built, never in CI); `lapidary.spec.ts` the cutting bench and that the classic and TSL materials agree in colour; `network.spec.ts` what a load fetches and what its scripts weigh (a new first-load file has to be added to its list on purpose); `depth.spec.ts` both depth buffers against the same baselines; `post.spec.ts` what the post pass touches and what it must not; `quality.spec.ts` on-demand rendering, `?debug=1` and Save PNG; `visual.spec.ts` screenshot baselines of the 3D view at a pinned 980 × 644 (`pinViewport`; Linux only; re-record with `npx playwright test visual --update-snapshots` and look at the pictures). Every test also fails on a `pageerror` or a request to another origin. `?e2e=1` installs `window.__lab` (`labHook.ts`): the session starts paused, `run(seconds)` advances it in identical steps (with `?worker=off`, which `openLab` sets, because `run` is synchronous), and decoration is stilled (`motion.still`; the crystal takes its pose at once), so two loads give the same picture byte for byte. A new mode or scale goes in `MODES` in `e2e/fixtures.ts` (`smoke.spec.ts` counts the scale tabs against it; `responsive.spec.ts` opens it on the small screens).

Tests run on slow software GL, where one frame can take over a second, so never infer a state from timing. Wait on what the page says: `waitForIdle` (the render loop is asleep, `__lab.idle()`, and stays frameless) before reading the canvas or judging a paused scene; `data-measured` on the grading card before judging a cut. Never assert an exact frame count. CI has `retries: 1` as a net only: a test reported flaky is a bug to fix.

## Publishing

The site is <https://ford442.github.io/plant-growth-sim/> (GitHub Pages, source "GitHub Actions"). On a push to `main`, `ci.yml` runs `build` → `check` and four `e2e` shards, side by side → `package` → `deploy` (the one `dist/` that `build` made and every shard tested) → `live` (`network`, `offline` and `publish` specs against the published address). It is served under a path, so keep `base: './'` and never write a root-absolute address. `e2e/publish.spec.ts` opens the share and lesson links in `README.md`: if a change to the model or the save format breaks the share link, make a new one with **Share**, do not drop the test.
