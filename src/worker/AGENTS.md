# AGENTS.md — the sim worker (`src/worker/`)

The plant session off the page (issue #71; `docs/design/sim-worker.md`). The root `AGENTS.md` applies too.

- `src/worker/` — the plant session off the page. `start.ts` (`startSimWorker`, from `main.tsx` after `bootSession`; every fallback to the page), `simClient.ts` (page side: a `PlantRemote` for `simStore`), `simHost.ts` (worker side: owns the state and steps it), `frame.ts` (the exact flat `Float64Array` of every number + the `Side` message of what changed by identity), `protocol.ts` (messages; shared double buffer when `crossOriginIsolated`, else transferred buffers — the published site always transfers, `docs/design/sim-worker.md` §3), `soilBackend.ts` (which kernel, and its hand-over), `sim.worker.ts` (entry). `stores/simInterest.ts` says what the page wants beyond the frame (`useTissue()`, `useGardenField(overlay)`); `stores/simStatusStore.ts` + `RendererPanel` say what is running. Tests drive the real host through `testing/fakeWorker.ts`
- **URL switches:** `?worker=off`, `?soil=js|wasm|webgpu`. `?lesson=<id>` opens on a lesson (`lessons/link.ts`: a new lesson needs a row in `LESSON_MODES`, which `link.test.ts` holds to the modes' lists)

## Notes

- **The page never writes plant state while the worker runs.** A change is a `PlantEvent` through the store's `input` (it is shown at once, numbered, and applied again on top of older answers), or a whole session through `load`. A `useSimStore.setState` of plant fields is overwritten by the next frame. Only one tick is ever unanswered; do not post from a view
- **The mirror lags on purpose**: other plants' tissue, the focused tissue unless a view calls `useTissue()`, and the soil volume. Do not read those on the page without asking: `simWorker()?.pull()` for the whole state, `useGardenField` for the volume as bytes. A new field on plant or ecosystem state must be placed in `worker/frame.ts` (a compile error until it is): a number in the frame, anything else in `Side` if it can change
