# Plant Growth Simulator

**Interactive multi-scale simulation of flower and tree growth**, with two more organisms in the same lab: gemstones and the parasite *Toxoplasma gondii*. It runs entirely in the browser.

**Try it: <https://ford442.github.io/plant-growth-sim/>**

- [A shared garden](https://ford442.github.io/plant-growth-sim/?s=r.Zc9NasNADAXgu7y1GsYmDe2covvSxdSWE5X5MSNNQgi-e5lAAyU7IdB7n25YSk3B4LHGkC2G75fKk6wMwpmrSsnwA-GntJpDhL-hVDlK7pOuPAkrPLTlJZYLVxC0SPyoZZHI8IglJBAuHOzEtV8Zp5VrsFYZfhwJp5ZkFrvCu92BEOV4sj6_vRLWu0Ys2F3iCBfJM_ywGzfCFCUF456aQm7dt4SofL9T7m_9tfWHyrIomz4h3D_DQzA81Q-P-o2gzDP86MaD27uBMIcr_LsjHJt2_0bgqehVjRO81cZ9c-bcBZ9fPcF4Vfj9m3PbLw): a share link that re-grows 100 days from their seeds, to a sunflower in flower on 10 July
- [A guided lesson](https://ford442.github.io/plant-growth-sim/?lesson=liebig): “Liebig’s barrel”, what limits growth

## Plants

![Plant mode, Architecture view: a sunflower in flower in summer, with the season dial and the growth readouts](docs/media/modes/plant.jpg)

Watch a bed of plants live through a year: a seeded climate with a moving sun, storms and changing day length, and plants that bud, flower, turn colour leaf by leaf, drop their leaves and rest. Six species (sunflower, oak, rose, fern, bamboo, ivy) share the soil and the light, set seed and die, so a garden finds its own composition. Sow, water and fell by hand, right in the view, and take back what you regret.

Zoom from the bed and the garden, through one plant's branches, to a leaf with its stomata, a stem cross-section with dividing cells, and the soil its roots drink from. Change the weather or the soil and see what holds growth back; compare two runs from the same seeds and export the growth curves as CSV or JSON, or the plant as GLB.

[What each plant view shows](docs/views/plant.md)

## Gems

![Gem mode, Crystal view: a growing amethyst crystal with its c axis](docs/media/modes/gem.jpg)

Grow six gemstones, each by its own rule, from rock crystal to diamond, ruby and topaz. Watch them nucleate, follow one specimen with its growth phantoms, fit a cut inside the rough and grade the stone, and look at the lattice growing atom by atom.

[What each gem view shows](docs/views/gem.md)

## Parasites

![Parasite mode, Tissue view: parasites dividing in vacuoles inside host tissue, with the host's health and immunity](docs/media/modes/parasite.jpg)

A life-cycle sim-game of *Toxoplasma gondii*: invade, divide and egress in an intermediate host's tissue, hide from immunity as a cyst, reach a cat and survive in the soil, across seven views and seven objectives.

[Systems, views and objectives](docs/views/parasite.md)

## Learning with it

- **Guided lessons** in each mode's sidebar: Liebig’s barrel, water only comes from the soil, rings record seasons, why a plant wilts on a bright dry afternoon in wet soil, gardening by hand, why fast growth clouds a gem, latency is a switch, and the lytic loop. Each step can be done by hand or with “Do it for me”, and your own session is set aside and offered back
- **Why?** under each readout says what is holding growth back right now, what is happening to the crystal, or what the host and parasite are doing
- **Glossary and references:** underlined terms define themselves; **References** in the footer lists the sources ([`docs/research/sources.md`](docs/research/sources.md))
- **Keyboard:** Space plays and pauses, `[` `]` change speed, number keys switch views, letters pick a garden tool, `?` lists them all and offers colour-safe palettes. Reduced-motion settings are respected, and a status line reads the state to screen readers
- **Links:** `?lesson=` with `liebig`, `soilWater`, `rings`, `wilt`, `gardener`, `inclusions`, `latency` or `lytic` opens on that lesson; **🔗 Share** in any sidebar copies a link to the garden as it is
- **Offline:** the app is installable, and plant mode works with no network after one visit. A mode's own code is kept the first time you open it
- **Phones and tablets:** on a narrow screen the view sits on top and the controls in a sheet under it, the pickers scroll sideways, and the sliders and buttons are sized for a thumb
- The interface text is a typed catalogue (`src/i18n/`), English only so far

## Running it

```bash
npm install
npm run dev     # Vite dev server
npm run lint
npm test        # pure simulation and app logic, in node
npm run e2e     # the built app in headless Chromium (first: npx playwright install chromium)
E2E_BASE_URL=https://ford442.github.io/plant-growth-sim/ npx playwright test network offline publish --project=desktop   # the published site
```

The C++ soil kernel is optional. Without it the JavaScript kernel is used, with the same results.

```bash
npm run build:wasm   # needs emsdk, version in native/emsdk-version.txt
```

Address switches: `?renderer=webgpu`, `?quality=low|medium|high|ultra` (pins render quality, which otherwise follows the frame rate), `?lod=low|medium|high|ultra`, `?debug=1` (frame statistics), `?fresh` (a new session), `?lesson=<id>` (open on a lesson). A paused scene stops rendering until you touch it.

## How it is built

Vite, React, TypeScript, React Three Fiber on Three.js, and Zustand. The simulation is pure code under `src/simulation/`, runs in a Web Worker, and is deterministic: the same seed gives the same garden at any speed, which is what makes share links work.

Every push to `main` publishes, after the checks and browser tests pass. On the published site the **Renderer** panel reads:

> Simulation in a worker (transferred frames), soil kernel: wasm.

The frames are copied rather than shared, because GitHub Pages cannot send the headers shared memory needs. With `?renderer=webgpu` on a real GPU the kernel reads `webgpu`.

WebGPU is opt-in and never required: with no adapter the same renderer runs on its WebGL2 backend, and if that fails to load the app falls back to `WebGLRenderer`. Plant and gem modes honour it; parasite mode always uses WebGL.

| To read about | See |
| --- | --- |
| how a plant gets its shape | [`docs/design/architecture.md`](docs/design/architecture.md) |
| the worker and the soil kernels | [`docs/design/sim-worker.md`](docs/design/sim-worker.md) |
| the depth buffer, tone mapping and frame cost | [`docs/design/rendering-pipeline.md`](docs/design/rendering-pipeline.md) |
| WebGPU and TSL | [`docs/design/webgpu-tsl.md`](docs/design/webgpu-tsl.md) |
| parasite mode's design and parameters | [`docs/design/parasite-mode.md`](docs/design/parasite-mode.md), [`docs/research/toxoplasma-gondii-parameters.md`](docs/research/toxoplasma-gondii-parameters.md) |
| working on the code | [`AGENTS.md`](AGENTS.md) |

What is planned is in the [GitHub issues](https://github.com/ford442/plant-growth-sim/issues).

## License

MIT, see [`LICENSE`](LICENSE).
