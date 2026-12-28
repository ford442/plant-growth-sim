# Plant Growth Simulator

**Interactive multi-scale simulation of flower and tree growth**  
Visualize realistic growth patterns, cellular processes, root water uptake, and environmental interactions (weather, temperature, light, humidity).

**Try it: <https://ford442.github.io/plant-growth-sim/>**

- [A shared garden](https://ford442.github.io/plant-growth-sim/?s=r.Zc9NasNADAXgu7y1GsYmDe2covvSxdSWE5X5MSNNQgi-e5lAAyU7IdB7n25YSk3B4LHGkC2G75fKk6wMwpmrSsnwA-GntJpDhL-hVDlK7pOuPAkrPLTlJZYLVxC0SPyoZZHI8IglJBAuHOzEtV8Zp5VrsFYZfhwJp5ZkFrvCu92BEOV4sj6_vRLWu0Ys2F3iCBfJM_ywGzfCFCUF456aQm7dt4SofL9T7m_9tfWHyrIomz4h3D_DQzA81Q-P-o2gzDP86MaD27uBMIcr_LsjHJt2_0bgqehVjRO81cZ9c-bcBZ9fPcF4Vfj9m3PbLw): a share link that re-grows 100 days from their seeds, to a sunflower in flower on 10 July
- [A guided lesson](https://ford442.github.io/plant-growth-sim/?lesson=liebig): “Liebig’s barrel”, what limits growth

Every push to `main` publishes, after the checks and browser tests pass. On the published site the **Renderer** panel reads:

> Simulation in a worker (transferred frames), soil kernel: wasm.

The simulation runs off the page, its frames are copied rather than shared (GitHub Pages cannot send the headers shared memory needs; see [`docs/design/sim-worker.md`](docs/design/sim-worker.md)), and the soil is stepped by the C++ kernel. With `?renderer=webgpu` on a real GPU the kernel reads `webgpu`.

## Vision

A beautiful, educational, and scientifically grounded web app that lets you:

- Watch plants grow over time using real botanical growth models
- Zoom from **whole plant / forest scale** → **branch architecture** → **leaf and stem tissue** → **root system in soil**
- See **water flowing** from soil → roots → xylem → leaves (animated)
- Watch a whole **year**: a seeded climate with a moving sun, storms and changing day length, and plants that bud, flower, turn colour leaf by leaf, drop their leaves and rest
- Let a **garden** find its own composition: plants compete for light and water in shared soil, set seed, come up and die over simulated years
- Control weather and watch the plant respond (drought stress, optimal growth, cold dormancy, etc.)
- Switch between species with different growth habits (trees, flowers, vines, grasses)
- Read, compare and export the **growth curves**: what the plant became day by day, what held it back, and what it would have become in another climate, soil or species
- Export models / growth data

### Core Tech Stack (planned)
- **Vite + React 19 + TypeScript**
- **React Three Fiber + Three.js + WebGPU** (preferred for performance & modern shaders) — optional and opt-in so far, see [WebGPU / TSL](#webgpu--tsl-experimental)
- **TSL (Three Shading Language)** for music-reactive / weather-reactive plant shaders (first one: the leaf material)
- L-systems + parametric / functional-structural plant models (FSPM)
- Simple soil moisture + root architecture model
- Weather engine (temperature, RH, PAR, precipitation, wind)

### Multi-scale Views
1. **Macro** – full plant or small garden with weather effects
2. **Architecture** – L-system / space-colonization branching with growth animation
3. **Tissue / Cellular** – a stem cross-section showing cambium, xylem/phloem and growth rings, with the cells dividing, enlarging and hardening (see [Cellular view](#cellular-view))
4. **Roots** – a soil slice under the plant: water, dissolved minerals, cement and nodules, with the root system drawing on it (see [Roots view](#roots-view)); root hairs still to come
5. **Leaf** – a leaf cut across and its underside, with stomata that open and close, water going out and carbon dioxide coming in (see [Leaf view](#leaf-view))
6. **Garden** – the whole population on the block of soil it shares, which can be cut open (see [Garden](#garden))

Macro draws the bed with bounded, instanced stem and leaf meshes. Click a plant or
choose it in the **Bed** panel; Architecture, Leaf, Cellular and Roots follow that
individual's physiology, tissue and soil. Changing the soil profile rebuilds the
soil; choosing a species replants only the selected slot. Selection never changes
how anything grows.

### Plant Species (initial targets)
| Species | Type | Growth model focus |
|---------|------|--------------------|
| Sunflower | Flower | Phototropism, rapid stem elongation, large leaves |
| Oak / Maple | Tree | Strong apical dominance, secondary thickening |
| Rose | Shrub/Flower | Branching, flowering cycles |
| Fern / Barnsley | Frond | Classic L-system fractal |
| Grass / Bamboo | Monocot | Tillering, rapid vertical growth |
| Vine (e.g. Ivy) | Climber | Thigmotropism, search for support |

## Learning with it

- **Guided lessons** in each mode's sidebar: Liebig’s barrel, water only comes from the soil, rings record seasons, why a plant wilts on a bright dry afternoon in wet soil, why fast growth clouds a gem, latency is a switch, and the lytic loop. Each step can be done by hand or with “Do it for me”, and your own session is set aside and offered back
- **Why?** under each readout says what is holding growth back right now, what is happening to the crystal, or what the host and parasite are doing
- **Glossary and references:** underlined terms define themselves; **References** in the footer lists the sources ([`docs/research/sources.md`](docs/research/sources.md))
- **Keyboard:** Space plays and pauses, `[` `]` change speed, number keys switch views, `?` lists them all and offers colour-safe palettes. Reduced-motion settings are respected, and a status line reads the state to screen readers
- **Links:** `?lesson=` with `liebig`, `soilWater`, `rings`, `wilt`, `inclusions`, `latency` or `lytic` opens on that lesson; **🔗 Share** in any sidebar copies a link to the garden as it is
- **Offline:** the app is installable, and plant mode works with no network after one visit. A mode's own code is kept the first time you open it
- **Phones and tablets:** on a narrow screen the view sits on top and the controls in a sheet under it, the pickers scroll sideways, and the sliders and buttons are sized for a thumb
- The interface text is a typed catalogue (`src/i18n/`), English only so far

## Growth curves

The **Growth curves** panel in the plant sidebar draws the focused plant's last 365 days: height, biomass, water, calcium nutrition and growth, and under them a lane for each factor that held growth back, marked on the days it did. Point at a day, or move with the arrow keys, to read every curve at once; **Table** has the same numbers.

- **What if…** grows the same garden again from the same seeds with one thing changed from the first day (climate, soil, the plant's species or one weather slider) and draws both runs together. The second run is grown when you press **Compare**, to the day the first is on; a year of a full garden takes a while and can be cancelled. Only the six plants a garden starts with can be compared, because what comes up later is different in every run.
- **Download growth data**, under Save and Share: the plant's history as CSV (a row per day), the garden's census as CSV (plants per species every ten days), or both as JSON. Numbers are not rounded, and units are in the column names. Height, biomass, water and nutrition are as they stood at the end of the day; growth and weather are the day's means.

## Leaf view

Water does not stop at the top of the stem. The **🍃 Leaf** tab shows where it goes:

- **Left:** the underside of a leaf, face-on, at the species' own density of stomata. Each opens and closes with the simulated conductance.
- **Right:** the leaf cut across: epidermis, palisade and spongy cells, a vein and the stomata. Water leaves the vein, evaporates inside and drifts out; carbon dioxide comes in by the same pores. More dots mean more flux.

Stomata open with light and close as the air dries (vapour pressure deficit) or the leaf runs short of water, and they take a while to do it. How open they are, times the pull of the air, wind and leaf area, is what the plant asks of the soil. It is also how much carbon dioxide gets in, so closing them saves water and costs growth: the **Limiting** readout then says *stomata*. On a hot, dry, windy day that happens in wet soil too, because the stem cannot lift water as fast as the leaves lose it. The lesson *Thirsty with wet feet* walks through it.

At time-lapse speeds the view shows each day's noon; slow the clock below about 0.1 d/s to watch the stomata open in the morning and close at dusk. In the **Roots** view the same water can be followed from the soil through roots, stem and branches to the leaves, where it leaves as vapour.

## Cellular view

The **🧬 Cellular** tab is a real stem cross-section rather than a decoration. It has two linked pictures:

- **Stem disc** (left) — the whole slice: pith, primary xylem, one band per growth ring (pale earlywood then dark latewood, with vessel pores and medullary rays), the cambium, phloem, cortex and skin. It thickens as wood is added. The white box at 3 o'clock is the strip the lens magnifies.
- **Cell lens** (right) — that strip at cell scale, one row per radial file, pith on the left and bark on the right. The bright teal column is the **vascular cambium**, the only layer that divides.

What the cells do:

| Process | What you see |
|---|---|
| **Cell cycle** | A cambial cell swells through G1 → S → G2 (its nucleus grows and changes shade), waits at a G2/M checkpoint, then runs mitosis: chromosomes condense, line up on the equator, split to the two faces, and a white **cell plate** grows across before the cell divides in two. |
| **Periclinal division** | The inner daughter leaves as **xylem** and the outer stays cambial; every few divisions (species-dependent) the outer daughter becomes **phloem** instead. |
| **Expansion and hardening** | New cells swell with turgor, then thicken their walls. Xylem dies as it matures: **vessels** empty into round water-filled pipes (blue) and **fibres** become dense and dark. Late small fibres get the thickest walls, which is what makes latewood dark. |
| **Growth rings** | One ring per simulated year, opened by the climate's spring and closed by its autumn (under manual weather, which has no year, a 20-day season stands in): big thin-walled earlywood cells first (wide vessels in ring-porous oak), small thick-walled latewood last, then a dormant gap in which the cambium rests. Pale lines mark the boundaries. |

Weather drives it through the same inputs as the rest of the plant:

- **Drought** (low plant water status) slows division, and stricter still stops cell *enlargement*, so a mild deficit gives small cells first. Under severe drought cambial cells stop at the G2/M checkpoint, living cells shrivel and dull, vessels fill with air, and the ring comes out narrow.
- **Cold or heat** arrests the cambium below roughly 4 °C and above roughly 40 °C. **Low light** limits the sugar supply for new cells.
- Wall hardening only needs warmth, so drought-stunted cells still harden: narrow, dense wood.

The status strip under the viewport says in a sentence what the cambium is doing and why, with live meters for division, enlargement and the cell-cycle mix. The sidebar panel has the ring counts and a legend. Bamboo and fern are shown with the same model for comparison, but note that monocots and ferns have no vascular cambium (the panel says so).

## Seasons (plant mode)

A new session starts on 1 April in a temperate climate and the year runs from there: at the default speed (0.5 d/s) one takes about 12 minutes.

| | |
| --- | --- |
| **Climate** | Four presets (temperate, mediterranean, tropical, continental). The sun's height and the length of the day come from latitude and date; temperature has seasons and a day/night swing; rain comes as storms; wind gusts. Seeded, so the same day always has the same weather at any speed. |
| **Push the climate** | The weather sliders shift it: warmer or colder, more or less rain, light, humidity, wind. |
| **Manual weather** | Sets the five values by hand, as before there were seasons: the calendar stops and every plant stays in full leaf. |
| **Oak and rose** | Rest in winter until they have had enough cold, open their buds with the spring warmth, flower, turn leaf by leaf as the days shorten and cool, and drop their leaves. |
| **Sunflower** | An annual: flowers in summer, goes to seed and dies. Replant it from the bed. |
| **Ivy, fern, bamboo** | Evergreen; ivy flowers in autumn. |
| **On screen** | The dial shows the date, the day's length and what the focused plant does next. At slow speeds the sun crosses the sky and night falls; at time-lapse speeds the light holds at mid-morning and follows the season only, so days do not flicker. Rain falls and splashes, and in the Roots view its wetting front sinks through the soil. |

## Garden

A new session is a small ecosystem that starts from six plants and holds at most 32.

| | |
|---|---|
| **Shared soil** | 131 072 cells of water and dissolved calcium under the whole bed, flowing sideways as well as down. Where root zones overlap, both plants drink from the same cells. |
| **Shared light** | Leaves shade whatever stands behind them as the sun moves. A fern beside a tall oak grows measurably slower, and recovers when the oak is felled. |
| **Seeds** | After flowering a plant sets seed by its size. By species the seeds fall, blow away, are carried off by animals or spread by runners; they rest, then come up in a warming spring where there is water, light and room. |
| **Death** | By age, by starvation in the shade, or after seeding (sunflowers). |

The **🏡 Garden** tab shows the plants on their soil. Colour it by water, root uptake or
calcium, cut it open with the slider, and follow the population over the years in the panel.
**Shared soil and light** switches the whole thing off, for plants that never meet. Everything
follows from one seed, so a share link regrows the same garden.

The simulation runs in a Web Worker. The soil has three interchangeable kernels: JavaScript,
C++ compiled to WebAssembly SIMD (about 17 times faster, same results to the bit) and WebGPU
compute. Each falls back to the next, and the **Renderer** panel says which one is running.

```bash
npm run build:wasm   # optional: needs emsdk, version in native/emsdk-version.txt
```

Without that step the JavaScript kernel is used. Design, numbers and fallbacks:
[`docs/design/sim-worker.md`](docs/design/sim-worker.md).

## Roots view

The **🌱 Roots** tab is a vertical soil slice under the plant (4.8 m × 2.4 m, 24 × 16 cells) that the plant actually lives on: rain reaches the plant only through it.

| Process | What happens |
|---|---|
| **Water** | Rain infiltrates the top, water above field capacity drains down (leaching solutes out of the bottom), capillary flow evens it out and lifts it to a drying surface, the surface evaporates, and roots take up water to meet transpiration demand. The plant's **water status** follows uptake ÷ demand. |
| **Minerals** | Pore water carries dissolved **silica** (solubility rises with temperature) and **calcium carbonate** (solubility falls with temperature and rises with soil CO₂). Undersaturated water dissolves the parent material and earlier cement; a large exchangeable-calcium pool on clay buffers it. |
| **Mineral–root interactions** | Roots take water but leave most solutes behind, so a drying root zone concentrates minerals. Root exudates speed silicate weathering; root respiration raises soil CO₂, which holds calcite in solution until the plant slows and the CO₂ falls. Calcium leached below the roots by heavy rain leaves the plant short of **calcium nutrition**, which slows growth. |
| **Precipitation** | Supersaturated water (S > 1) cements pores (less water storage; over 50 % is a **hardpan** that stops roots that have not crossed it yet) and nucleates nodules with the classical J ∝ exp(−B / ln²S) law used for crystals, several times likelier on roots. Nodules grow with the same BCF law as gem crystals. |

Three soils to try (sidebar → **Soil & minerals**):

- **Meadow loam** — the control: buffered, fertile, minerals stay dissolved for weeks.
- **Volcanic ash** — stop the rain and let the plant dry the soil: chert nodules nucleate around the roots, the biggest become **root-channel geodes**, and the surface crusts into silcrete. Heavy rain leaches the scarce calcium. **Grow its quartz lining in Gem mode →** opens the amethyst geode crystal sim.
- **Limestone rendzina** — alternate rain and dry spells: calcite precipitates on the roots as **rhizoliths** and builds a calcic horizon at the base of the root zone.

Overlays colour the slice by water, silica or calcite saturation, cement or root density. Mineral time is compressed like the gem sim's (real calcretes and geodes take centuries).

## Gem mode

Switch **🌿 Plants / 💎 Gems** in the header to grow crystals instead of plants (same clock and playback controls).

| Gemstone | Mineral · system | Distinct growth rule |
|----------|------------------|----------------------|
| Rock crystal | Quartz · trigonal (32) | Long m-prisms with r > z rhombohedra; above the α–β inversion it grows hexagonal bipyramids |
| Amethyst | Quartz · trigonal | Stubby geode points; Fe poisons the prism; colour bleaches irreversibly to citrine when heated |
| Diamond | Diamond · cubic (m-3m) | Cube → cubo-octahedron → octahedron with temperature; resorbs into dodecahedroids outside its field |
| Ruby | Corundum · trigonal (-3m) | Barrel bipyramids when cool, flat hexagonal tablets when hot; Cr³⁺ pink → red |
| Emerald | Beryl · hexagonal (6/mmm) | Flat-topped prisms that lengthen with supersaturation |
| Topaz | Topaz · orthorhombic (mmm) | Rhombic prisms with dome/dipyramid wedges |

- **Formation** — crystals nucleate on matrix rock / a geode / kimberlite (classical nucleation: high saturation → crowded druse)
- **Crystal** — one specimen with refractive optics, Miller-index face labels and growth phantoms recorded whenever conditions change
- **Cut** — a lapidary bench: fit one of six cuts inside the ghosted rough, turn it, change its angles, and watch yield, clarity, colour and light return change; lift the finished stone out, turn it under a lamp, export it as GLB. Fast growth clouds the stone, and changes of conditions leave colour bands in it
- **Lattice** — real unit cells (diamond, α-quartz, corundum, beryl, topaz) growing layer by layer via spiral step-flow, 2D island nucleation or kinetic roughening, with frozen-in vacancies and dopants
- Controls: temperature, pressure (log), saturation, dopant level, plus a clickable P–T stability diagram

The habit is a kinetic Wulff construction: each face family advances at its own normal growth velocity and the crystal is the intersection of the half-spaces.

## Parasite mode

Switch **🦠 Parasites** in the header for an in-browser *Toxoplasma gondii*
life-cycle sim-game: the same multi-scale lab stack, but the organism is a
stage machine running across soil, an intermediate host's tissue and a cat's
gut. Design decisions and the time-scale mapping are in
[`docs/design/parasite-mode.md`](docs/design/parasite-mode.md); every parameter
traces to [`docs/research/toxoplasma-gondii-parameters.md`](docs/research/toxoplasma-gondii-parameters.md).

### Systems

| System | What it models |
|---|---|
| **Glideosome** | Gliding as periodic *inward traction*: a ring runs apex→posterior each cycle and the parasite pulls itself through it along a true helix, peaking at ~3 µm/s. Lose the adhesin (ΔMIC2) and the ring slips. |
| **Moving junction** | The strict invasion sequence — MIC release → apical reorientation → RON2/4/5/8 injection → AMA1–RON2 ring → traction through the ring → sealed vacuole. ROM4/5 shed free AMA1 meanwhile, so dawdling costs the receptor. |
| **BFD1 / BFD2** | The latency switch. Stress opens BFD1 translation, BFD1 drives BFD2, BFD2 promotes BFD1 — the loop latches and the cyst becomes irrevocable until host immunity collapses. |
| **Egress** | FNT1/2 acidify the vacuole → Ca²⁺ spike → TgPLP1 oligomerises into ~100 Å pores → both membranes fail. Δplp1 stays trapped and the host destroys the cell instead. |
| **Host immunity** | IL-12, IFN-γ, IRG, NO and ROS fields with a delayed adaptive arm; ROP16 polarises macrophages to M2, ROP18+ROP5 shield the vacuole from IRG, TgIST represses STAT1. |
| **Niches** | Skeletal and cardiac muscle, retina, CNS cortex and amygdala, each with its own tropism weight and immune privilege. |

### Views

- **Soil** — the oocyst field: 1–5 day sporulation, then months of weathering
- **Tissue** — host cells, vacuoles, cysts growing 5 → 70 µm, gliding parasites with their traction rings
- **Cell / PV** — one vacuole: the rosette, the junction ring, the pores
- **Organelle** — a tachyzoite cut open: 22 subpellicular microtubules, the 14-fibre conoid, apicoplast, rhoptries, micronemes

### Objectives

**Quiet tenant** (default — bank 8 mature cysts without killing the host),
**Amygdala garden**, **Close the loop** (tissue → cat → soil → new host),
**Oocyst winter** (365 shelf days), and **ΔBFD1 — runaway**. Challenge
modifiers knock out BFD1, PLP1 or MIC2, or lock latency permanently
(*Hammondia*-style). Four comparative Sarcocystidae presets are selectable.

```bash
npm test   # 51 tests over the pure simulation
```

## WebGPU / TSL (experimental)

The app renders with the classic WebGL renderer by default. To try the
WebGPU renderer and the first TSL node material (plant leaves: veins,
chlorophyll loss, back-scattered light, rain wetness, wind flutter), open the
app with **`?renderer=webgpu`** or use the **Renderer** panel in the plant
sidebar.

- **Never required.** With no WebGPU adapter the same renderer runs on its WebGL2
  backend; if even that fails to load, the app falls back to `WebGLRenderer`.
- **Plant and gem modes** honour it; parasite mode always uses WebGL.
- Audit of the dependency versions, the fallback chain, what was and was not
  verified, and the steps to port another mode:
  [`docs/design/webgpu-tsl.md`](docs/design/webgpu-tsl.md).
- Depth buffer, tone mapping, the post pass and the frame-cost bench (either renderer):
  [`docs/design/rendering-pipeline.md`](docs/design/rendering-pipeline.md).

## Project Structure (target)

```
plant-growth-sim/
├── public/
├── src/
│   ├── components/
│   │   ├── PlantViewer.tsx       # Main R3F canvas
│   │   ├── WeatherControls.tsx
│   │   ├── SpeciesSelector.tsx
│   │   ├── ScaleNavigator.tsx    # Macro / Tissue / Root tabs
│   │   ├── CellularView.tsx
│   │   ├── RootSystem.tsx
│   │   └── UI/
│   ├── simulation/
│   │   ├── LSystem.ts
│   │   ├── GrowthEngine.ts      # time-stepped biomass + architecture
│   │   ├── WaterUptake.ts
│   │   ├── Weather.ts
│   │   └── species/
│   ├── shaders/                 # TSL node materials
│   ├── hooks/
│   ├── stores/                  # Zustand for sim state
│   ├── App.tsx
│   └── main.tsx
├── docs/                       # Diátaxis style
├── AGENTS.md
├── package.json
└── ...
```

## Getting Started

```bash
npm install
npm run dev     # Vite dev server
npm run lint
npm test        # pure simulation and app logic, in node
npm run e2e     # the built app in headless Chromium (first: npx playwright install chromium)
E2E_BASE_URL=https://ford442.github.io/plant-growth-sim/ npx playwright test network offline publish --project=desktop   # the published site
```

Address switches: `?renderer=webgpu`, `?quality=low|medium|high` (pins render quality, which otherwise follows the frame rate), `?lod=low|medium|high|ultra`, `?debug=1` (frame statistics), `?fresh` (a new session), `?lesson=<id>` (open on a lesson). A paused scene stops rendering until you touch it.

## Roadmap (high level)

### Phase 0 – Scaffold (now)
- [x] Repo + README
- [x] Vite + React + TS + R3F + WebGPU setup
- [x] Basic L-system tree + flower that grows over time
- [x] Weather panel (temp, light, water)

### Phase 1 – Core Simulation
- [ ] Functional-structural growth (biomass allocation)
- [x] Root architecture + soil water / mineral field (Roots view)
- [x] Animated water flow in vasculature
- [ ] Species presets with different L-rules + parameters

### Phase 2 – Multi-scale
- [ ] Seamless zoom / scale switcher
- [x] Cellular cross-section with mitosis / expansion animation
- [x] Leaf cross-section with stomata
- [x] Soil moisture visualization
- [ ] Root hair detail

### Phase 3 – Polish & Export
- [ ] Beautiful TSL shaders (translucency, chlorophyll, rain droplets, etc.) — leaf prototype done (veins, chlorophyll, wetness, wind, back-scatter); stems and droplets open
- [ ] Time-lapse recording / export GLB of current plant
- [ ] Educational tooltips + glossary
- [x] Mobile / touch friendly controls

## Scientific Inspiration
- L-systems (Lindenmayer)
- Functional-Structural Plant Models (GreenLab, LIGNUM, etc.)
- Root water uptake (hydraulic architecture, soil–plant–atmosphere continuum)
- Space colonization algorithms for branching
- Existing tools: EZ-Tree, FloraSynth, SimRoot concepts

## License
MIT

---

**Next steps:** Scaffold full Vite project, working L-system demo that grows with time and weather influence, multi-view UI. Preferences? (specific first species, pure WebGPU, dark mode, etc.)
