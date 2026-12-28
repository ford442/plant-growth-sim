# AGENTS.md — shell components (`src/components/`)

The shell and what every mode shares. A mode's own views are in `src/modes/<mode>/`. The root `AGENTS.md` applies too.

- `src/App.tsx` — the shell: header, one `<Canvas>`, viewport overlay, sidebar, footer. It knows **no mode**: everything that differs between plants, gems and parasites comes from the active `ModeDefinition` (see "Modes" below). `<SimClock />` lives here, outside the Canvas and every Suspense boundary
- `src/components/ScaleTabs.tsx`, `modes/plant/WeatherPanel.tsx`, `modes/plant/SpeciesSelector.tsx` — UI. `components/SimControls.tsx` is the mode-agnostic simulation panel (play / pause / reset / speed, with slots for a mode's extra buttons and readout); each mode's own is `modes/<mode>/*Controls.tsx`
- `src/components/charts/` — for any mode: `SmallMultiples.tsx` (a row per measurement, one x for all, hover, arrow keys / Home / End, a table built only while open, optional second run per row and `lanes` for "one of several things a day"), `chartMath.ts` (pure; `CHART_COLOURS`, two hues held apart for every vision by `palettes.test.ts`, so the colour-safe switch changes nothing here). `PopulationChart` is one of these too. `src/export/table.ts` — `Column<T>` → `toCsv` / `toRows`; `persistence/download.ts` hands a file over. A mode passes its download buttons to `SimControls` as `data`

## Conventions

- Dark botanical UI (greens on near-black)
