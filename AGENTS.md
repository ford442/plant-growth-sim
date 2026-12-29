# AGENTS.md — Plant Growth Simulator

Guidance for AI agents and human collaborators working on this repo.
This file holds what applies everywhere. The rest is in an `AGENTS.md` beside the code: **read the one for a directory before changing anything in it** (index at the end).

## Project Goal
Interactive multi-scale browser simulation of plant growth (flowers + trees):
- Visual L-system / procedural architecture that grows over time
- Cellular / tissue views
- Root system + water uptake
- Weather (temp, light, humidity, rain, wind) driving growth rates and stress

## Tech Stack
- Vite 8 (Rolldown) + React 19 + TypeScript 7
- Two TypeScripts are installed on purpose: `tsc` (and `npm run build`) is 7, from `@typescript/native`; the `typescript` package is 6 (`@typescript/typescript6`, binary `tsc6`), because typescript-eslint needs a JS API that 7 does not ship yet. Bump both together
- React Three Fiber 9 + drei + Three.js ~0.188 (the version `package.json` pins; WebGPU is opt-in, `?renderer=webgpu`)
- Zustand for sim state
- Plant shapes: L-systems, being replaced species by species with forms grown from buds (`docs/design/architecture.md`); simple FSPM-style biomass model

## Running Locally

```bash
npm install
npm run dev       # Vite dev server
npm run build     # tsc -b && vite build
npm run typecheck # tsc -b alone
npm run preview
npm run build:wasm # optional: the C++ soil kernel (needs emsdk); without it the js kernel runs
```
`npm run lint` checks source and toolchain configs with ESLint's flat config, with `--max-warnings 0` (a warning fails it, locally and in CI; `react-refresh/only-export-components` is why a component file exports components only — constants and helpers go in their own module). `npm run build` typechecks all three TypeScript projects (app, tooling configs, e2e) before bundling.

Unit tests (pure code, node, no DOM):
```bash
npm test
```
`vitest.config.ts` has two projects: `simulation` (`src/simulation/**`, `isolate: false`, so a module's state is shared between files: scratch buffers must be fully written before they are read, which `soil/scratch.test.ts` checks by poisoning them) and `app` (everything else, isolated). `@react-three/*` is inlined and resolved as ESM so three loads once; `testing/threeCopies.test.ts` fails if a second copy appears.

Browser tests are `npm run e2e` (Playwright against a fresh production build, software GL): read `e2e/AGENTS.md` before writing or changing one.

## Rules that apply everywhere

- Do not break the tick loop. Time flows one way: `clockDriver` (real `dt`) → `simStore.tick` → `SimClient.tick` → **worker**: `SimHost` → `advanceClock` (clamp → accumulator → fixed steps) → `stepSession` → a frame back → `simStore` (without a worker, `simStore.tick` does the same steps itself: `localStep`), and the same `dt` → `gemStore.tick` → `advanceCrystal` (its own accumulator and step), plus whatever ticker the active lazy mode registered. Do not call `tick` from a `useFrame`, do not integrate with a raw frame `dt`, and do not add a second `requestAnimationFrame` clock. Play / pause / speed stay on `timeStore`; the accumulator is `simStore.clockAccumulator` (zeroed by `reset()`). Every plant step is exactly `PLANT_STEP_DAYS` (1/48 d): **speed changes how many steps run, never their size** (the model is explicit-Euler, so a step that depended on the slider gave a different plant — height differed in the 4th digit at day 10 between 0.5 and 3 d/s), so the same seed after the same number of steps is bit-identical at any speed and frame rate. `tick(0.1)` at 1 d/s is 4 steps (4.8 owed, 0.8 carried), not 0.1 d. Do not reintroduce a subdivide-a-big-step helper (`stepInDays` is gone) or a `days = dt × speed` step. `clock.test.ts` pins hitch clamping, the step cap, frame-rate and **speed** independence (day 10 at 0.05 / 0.5 / 3 d/s, `toEqual` on the whole state), pause and the seedling; `gemStore.test.ts` pins the crystal's step, its speed independence and its pause. `PLANT_STEP_DAYS` is the one constant to change if the plant step has to move; the test expectations written as `n × PLANT_STEP_DAYS` follow it (the crystal's `CRYSTAL_STEP_DAYS` is its own constant)
- Keep simulation pure (no Three.js objects inside store)
- Views derive geometry from pure state each frame (`useSimStore.getState()` in `useFrame`) instead of subscribing to per-tick values
- **Determinism:** the same seed and the same inputs give the same run, at any speed and frame rate. Nothing simulated may use `Math.random` or a frame `dt`; draws come from counters or a forked generator (details in the `AGENTS.md` of each simulation folder)
- **Keep it lazy.** Nothing the first load imports may statically reach a lazy mode's views, stores or simulation (`import type` is fine; it is erased). `modes.test.ts` walks the static import graph from `src/main.tsx` and fails if `App` can reach `GemMode`, `CrystalViewer`, `ParasiteViewer`, `parasiteStore`, `simulation/parasite/…` and the like. The gem *simulation* (`gemStore` → `CrystalGrowth`, `GemstonePresets`) is deliberately eager: the crystal ticks in every mode and `SoilPanel` seeds it. The parasite simulation is not, which is why its ticker is registered rather than imported (`modes/parasite/runtime.ts`). A lazy mode's stylesheet is imported by its entry only (`src/modes/AGENTS.md`)
- **Nothing opt-in in the first load:** TSL node materials and `three/webgpu` load through dynamic `import()` only (`src/rendering/AGENTS.md`)
- **Layers:** `src/simulation/` may not import from `stores/`, `components/`, `modes/` or `rendering/` (a lint rule)
- **Strictness:** `exactOptionalPropertyTypes` (write `x?: T | undefined` where `undefined` is passed) and `noPropertyAccessFromIndexSignature` (`env['CI']`) are on; `noUncheckedIndexedAccess` is deliberately off (reason in `tsconfig.base.json`)
- Prefer small, focused PRs

## Index

| Before changing | Read |
| --- | --- |
| the model: plants, soil, seasons, tissue, crystal, lapidary | `src/simulation/AGENTS.md` |
| the garden as a community, soil kernels | `src/simulation/ecosystem/AGENTS.md` |
| the parasite model | `src/simulation/parasite/AGENTS.md` |
| the sim worker | `src/worker/AGENTS.md` |
| stores and the clock | `src/stores/AGENTS.md` |
| the shell, charts | `src/components/AGENTS.md` |
| modes, lazy chunks, CSS and small screens, offline, adding a mode | `src/modes/AGENTS.md` |
| plant views | `src/modes/plant/AGENTS.md` |
| gem views | `src/modes/gem/AGENTS.md` |
| parasite views | `src/modes/parasite/AGENTS.md` |
| the renderer, shaders, frame cost | `src/rendering/AGENTS.md` |
| save, load, share | `src/persistence/AGENTS.md` |
| lessons, i18n, glossary, accessibility | `src/lessons/AGENTS.md` |
| browser tests, publishing | `e2e/AGENTS.md` |

Design notes and the reasoning behind them are in `docs/design/`, sources in `docs/research/`. The task board is GitHub issues.
