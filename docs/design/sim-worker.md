# The ecosystem, its soil kernels and the sim worker

How plant mode runs since issue #71: what is simulated, what steps the soil, which thread does it,
and what each part falls back to. The rules an edit must keep are in `AGENTS.md`; this is the why.

## 1. The model (`src/simulation/ecosystem/`)

| Part | File | In one line |
| --- | --- | --- |
| Shared soil | `volume.ts`, `soilKernel.ts` | 64 × 64 × 32 cells under the whole bed (12.8 m × 12.8 m × 2.4 m, 131 072 cells). Water and dissolved calcium drain, rise and spread sideways; each plant writes its root density into it |
| Shared light | `canopy.ts` | A 32³ voxel grid of leaf area, Beer–Lambert along the climate's sun direction. A plant's `lightMean` is the mean light at its own leaves, and it grows by that share |
| Life cycle | `population.ts` | Seed set after flowering ∝ biomass, dispersal by species, establishment by soil water + light + room, death by starvation or age. At most `POPULATION_CAP` = 32 plants |
| All of it | `ecosystem.ts` | `EcosystemState` beside the plot; one settling of soil and light every `ECO_STEPS` = 6 plant steps (1/8 day), births and deaths once a day |

Competition below ground is nothing more than cells shared in proportion to root density × pull.
Competition for light is nothing more than leaves in the same columns of light.

**Everything comes from one seed.** Each draw is a counter-based hash of the ecosystem's seed, the
day, and the seed's own number; a newborn's seed is its parent's seed and its ordinal. So a
session replays from its journal, and `golden.test.ts` pins twenty years.

**The ecosystem is a switch** (`setEcosystem`, "Shared soil and light" in the Garden panel). Off,
the bed is what it was: every plant on its own slice, no shade, no birth or death. A new session
has it on, the store's bare default and old saves have it off. Under manual weather there is no
calendar, so plants compete but nothing seeds or dies.

**The Roots view** still draws the 24 × 16 slice (cement, nodules and all), but in an ecosystem the
focused plant's slice is a *portrait*: its water is read out of the shared volume. Only the focused
plant has one.

## 2. The soil kernels (`kernels/`)

`SoilKernel.step(fields, params, days)` on struct-of-arrays `Float32Array`s, three ways:

- **js** is the reference, and what goldens are recorded on.
- **wasm** (`native/soil/soil_kernel.cpp`, C++17, `-O3 -msimd128`) is **bit-identical** to js. Both
  do the same correctly rounded f32 operations in the same order, and everything transcendental is
  folded into constants beforehand (`compileStep`). That is worth more than speed: a share link
  recorded on one opens to the same garden on the other.
- **webgpu** (`soilShader.ts`, raw WGSL) agrees within `WEBGPU_TOLERANCE` = 1e-4 of the field's
  largest value. It reads back only the per-plant totals each step; the fields come back a few
  times a second, and before a save.

Which one runs (`worker/soilBackend.ts`): a real GPU if the page was opened with
`?renderer=webgpu`, and only after four steps on the live device agree with js; else wasm if it
was built; else js. A software adapter is refused, being slower than either CPU kernel. A device
lost mid-session hands over to the CPU from the last copy read back.

No binary is committed: `npm run build:wasm` needs the emsdk version in `native/emsdk-version.txt`.
Without it the app builds and runs on js.

### Numbers

`bench/soil.html` under `npm run dev` (131 072 cells, one step, headless Chromium in a 4-core
container; the WebGPU column is **SwiftShader, a software GPU**, so it shows that the kernel is
right and says nothing about how fast it is):

| plants | js ms | wasm ms | webgpu ms (software) | wasm ÷ js | wasm error | webgpu error |
| -: | -: | -: | -: | -: | -: | -: |
| 0 | 11.0 | 0.60 | 335 | ×18.3 | 0 | 2.3e-7 |
| 6 | 13.0 | 0.70 | 277 | ×18.6 | 0 | 5.9e-7 |
| 16 | 14.9 | 0.80 | 303 | ×18.6 | 0 | 7.3e-7 |
| 32 | 17.1 | 1.00 | 349 | ×17.1 | 0 | 6.3e-7 |

The gate for keeping C++ in the repository was ×3. Part of the ×18 is the price js pays for being
bit-identical (`Math.fround` on every operation); against a js loop free to round as it likes,
which took 7–9 ms, wasm is still about ×10. It has not been timed on a real GPU: open the page
there (`?software` also accepts a software adapter).

## 3. The worker (`src/worker/`)

```
 page                                              worker
 clockDriver ── real dt, speed ──► SimClient ──► SimHost ── advanceClock ── stepSession ── kernel
 simStore  ◄── readFrame ───────── SimClient ◄── writeFrame + Side
 store actions ── PlantEvent ─────► input (seq) ──► applyPlantEvent ──► ack
```

- **The page restores the session first** (`bootSession`), so the first frame is right; the worker
  takes the state over when it is ready. Time starts then.
- **One tick is out at a time.** A slow worker is not flooded: the page adds up the time it owes,
  and the host clamps it as the clock clamps a long frame.
- **An answer is a frame and a side message.** The frame is one flat `Float64Array` (every plant's
  numbers, the focused plant's soil slice with its uptake field, the weather, the counters), exact
  to the bit. The side message carries only what changed by identity: births, logs, history days,
  the tissue while a view shows it, the garden view's overlay bytes. `frame.ts` lists the fields of
  every type it writes, so adding one to the state is a compile error until it is placed.
- **Inputs are shown at once.** The page applies its own event to its copy and sends it; when an
  answer is older than the event (`ack` < `seq`), the event is applied again on top.
- **The mirror lags on purpose** in what nothing draws: the other plants' tissue, the tissue while
  no view shows it, and the soil volume. Whoever needs those asks: `pull()` brings the store's
  copy fully up to date (saving to a file, sharing), `save()` returns the plant section as text
  (autosave), which also keeps the encoding of ~1.5 MB off the page's thread.
- **Watering changes the soil, so only the worker applies it.** The page writes the pour in the
  journal and leaves its own lagging volume alone. No kernel has an input for it: rain is one number
  for the whole bed in all three, and they have to agree. The pour is added to the `water` field
  between two steps, as a new `fields` object; each kernel takes the fields up again when that
  object changes, which on a GPU means reading them back before the pour and uploading them after.
- **Undo is not an event.** The host keeps the session from just before each sowing, watering and
  felling, journal and soil included (at most 12, 1.5 MB each), and goes on from there. Replaying
  without the event would give the same garden, after minutes.

### Shared memory or transfer

With `crossOriginIsolated` the answers go through a double buffer in a `SharedArrayBuffer`;
otherwise as transferred `ArrayBuffer`s that the page hands back for reuse. Isolation needs these
response headers:

```
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

**The published site (GitHub Pages) cannot send them, so there the shared-buffer branch is dead
code.** `simWorker.test.ts` runs it in node against the transferred path, and it was tried once by
hand in Chromium with the headers on `vite preview`; no automated test runs it in a browser. It is
kept, behind the `crossOriginIsolated` check in `worker/start.ts`, because it is small and a host
that can set headers gets it with no change to the app.

**Decided (issue #88): the service worker does not add the headers.** The app's own worker is the
only one that could, since one worker owns a scope (`coi-serviceworker` beside it is not possible),
so it would mean replacing `generateSW` with `injectManifest` and a hand-written service worker. That
buys about 0.05 ms a frame (what receiving a transferred answer costs), only from the second
visit, and in exchange the precache and runtime-cache rules become ours to maintain and every
response on the site goes through our code. Look again if a frame grows enough for the copy to
show in a profile, or if something needs `SharedArrayBuffer` for itself (wasm threads).

### What falls back to what

| Missing | Then |
| --- | --- |
| `Worker`, or it does not answer within 8 s, or `?worker=off` | The page steps the session itself, on wasm or js |
| The worker stops mid-session | The page goes on from the last autosave and says so |
| `crossOriginIsolated` (always, on GitHub Pages) | Transferred buffers |
| WebGPU, a real adapter, or agreement with js | wasm |
| The wasm build, or SIMD | js |

The Renderer panel says what is actually running. `?soil=js|wasm|webgpu` names a kernel.

### Main-thread cost

JS on the page's main thread per frame at speed 3, thread CPU time from Chrome performance traces
of the production build (8 s each, headless Chromium, software rendering, 4 cores):

| View | before #71 | `?worker=off` | worker |
| --- | -: | -: | -: |
| Architecture, new bed | 2.55 ms | 2.55 ms | **1.62 ms** |
| Macro, new bed | 2.63 ms | | **1.82 ms** |
| Garden, 32 plants | | 15.2 ms | 5.4 ms |

In the full garden about 0.7 ms of the rest is the mirror. Most of it is three.js submitting 32
plants' draws twice (view and shadow), and work done per second rather than per frame, which the
5 fps of software rendering spreads over few frames. Fewer draws, by merging plants' instances,
is the next step there.

## 4. Limits

- **The view cannot draw from the GPU kernel's buffers.** A `GPUDevice` cannot be shared between
  the worker and the page, so the voxels are coloured from bytes the worker sends (5 times a
  second) whichever kernel runs. Drawing straight from the storage buffer means moving either the
  renderer into the worker (`OffscreenCanvas`) or the soil back out of it.
- **A session stepped on WebGPU does not replay exactly.** Its share link is replayed on the CPU,
  as every link is, and ends in a garden close to the original rather than the same one. Its save
  file is exact.
- The gem crystal and the parasite world stay on the page.
