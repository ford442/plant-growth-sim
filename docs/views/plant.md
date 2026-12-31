# Plant mode

What each view shows. The controls and lessons are described in the [README](../../README.md).

## Views

1. **Macro** – the bed of six plants with weather effects
2. **Garden** – the whole population on the block of soil it shares, which can be cut open (see [Garden](#garden))
3. **Architecture** – the focused plant's stems, branches and leaves, growing
4. **Leaf** – a leaf cut across and its underside, with stomata that open and close, water going out and carbon dioxide coming in (see [Leaf view](#leaf-view))
5. **Cellular** – a stem cross-section showing cambium, xylem/phloem and growth rings, with the cells dividing, enlarging and hardening (see [Cellular view](#cellular-view))
6. **Roots** – a soil slice under the plant: water, dissolved minerals, cement and nodules, with the root system drawing on it (see [Roots view](#roots-view))

Macro draws the bed with bounded, instanced stem and leaf meshes. Click a plant (see
[Gardening by hand](#gardening-by-hand)) or
choose it in the **Bed** panel; Architecture, Leaf, Cellular and Roots follow that
individual's physiology, tissue and soil. Changing the soil profile rebuilds the
soil; choosing a species replants only the selected slot. Selection never changes
how anything grows.

## Species

| Species | Habit |
| --- | --- |
| Sunflower | An annual: one green stem, about thirty large leaves in a spiral and a single head, which flowers in summer, nods as it seeds, and dies |
| Oak | A tree with a strong leader and thickening wood; deciduous |
| Rose | A branching, flowering shrub; deciduous |
| Fern | Fronds; evergreen |
| Bamboo | Fast upright growth; evergreen |
| Ivy | A spreading vine that flowers in autumn; evergreen |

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
[`docs/design/sim-worker.md`](../design/sim-worker.md).

## Gardening by hand

Macro and Garden have a small palette of tools. Pick one there or by its key.

| Tool | Key | What it does |
|---|---|---|
| 👆 **Look** | L or Esc | Point at a plant to read its species, age, height and what holds it back; click to follow it. |
| 🌱 **Plant** | P | Click the ground to sow the chosen species. The rings show how far the crown and the roots of a grown plant reach; they are red outside the bed, too close to a stem, or when the bed is full. |
| 💧 **Water** | W | Hold to water a patch. The water fills the topsoil and sinks from there: colour the Garden by water to watch it. A pour is a fixed amount for each eighth of a simulated day, so on a paused clock each press gives one. |
| 🪓 **Fell** | F | Click a plant to take it out. The last one stays. |
| ↶ **Undo** | U | Back to just before the last thing done by hand, up to twelve times. The days since then are undone with it. |

A drag turns the view and never plants, waters or fells. On a touch screen a tap acts and a long
press shows what a tap would do. Without a pointer, pick a plant in the **Bed** panel: the buttons
under the list sow beside it, water it and fell it. Plants that never meet (**Shared soil and light**
off) can only be looked at.

What is done by hand is part of the run, so a share link grows the same garden again. The lesson
*Gardening by hand* walks through it.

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

## Growth curves

The **Growth curves** panel in the plant sidebar draws the focused plant's last 365 days: height, biomass, water, calcium nutrition and growth, and under them a lane for each factor that held growth back, marked on the days it did. Point at a day, or move with the arrow keys, to read every curve at once; **Table** has the same numbers.

- **What if…** grows the same garden again from the same seeds with one thing changed from the first day (climate, soil, the plant's species or one weather slider) and draws both runs together. The second run is grown when you press **Compare**, to the day the first is on; a year of a full garden takes a while and can be cancelled. Only the six plants a garden starts with can be compared, because what comes up later is different in every run.
- **Download growth data**, under Save and Share: the plant's history as CSV (a row per day), the garden's census as CSV (plants per species every ten days), or both as JSON. Numbers are not rounded, and units are in the column names. Height, biomass, water and nutrition are as they stood at the end of the day; growth and weather are the day's means.
