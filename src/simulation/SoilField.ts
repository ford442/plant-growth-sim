/**
 * Soil mineral field — pure state + step function (no Three.js), the soil-side
 * counterpart of CrystalGrowth.ts and the bridge between plant and gem modes.
 *
 * A vertical slice of soil under the plant, SOIL_COLS × SOIL_ROWS cells. Each
 * cell holds pore water and two dissolved minerals:
 *   - silica (SiO₂(aq)) — released by weathering silicate grains (volcanic ash,
 *     feldspar); solubility rises with temperature
 *   - calcium carbonate (Ca²⁺ + HCO₃⁻) — released by dissolving calcite;
 *     solubility *falls* with temperature and rises with the CO₂ pressure in the
 *     soil air, i.e. with root respiration
 *
 * Per step:
 *  1. Water: rain infiltrates the top, gravity drains water above field
 *     capacity downwards (carrying solutes: leaching), capillary diffusion
 *     evens it out (and lifts it towards a drying surface), the surface
 *     evaporates, and roots take up water to meet the plant's transpiration
 *     demand. Roots and evaporation take water but leave most solutes behind,
 *     so the rhizosphere concentrates minerals as it dries.
 *  2. Chemistry: undersaturated pore water (S = c / c_eq < 1) dissolves
 *     parent material and earlier cement; root exudates speed silicate
 *     weathering and root CO₂ raises calcite solubility. Calcium also swaps
 *     with a large exchangeable pool on clay and humus, which buffers it
 *     against leaching for weeks.
 *  3. Precipitation: supersaturated water (S > 1) cements pores (shrinking
 *     their water capacity; enough cement becomes a hardpan roots cannot
 *     cross) and nucleates nodules with the classical J ∝ exp(−B / ln²S) law
 *     used for crystals. Roots are the templates: nucleation is several times
 *     likelier where roots are dense, so nodules, rhizoliths and root-channel
 *     geodes form around the root system. Nodules grow with the same BCF law
 *     as the gem crystals.
 *  4. Roots: the root front deepens with the plant's growth rate, but stops at
 *     a hardpan; root density is derived from the front, the species' root
 *     architecture and the cement.
 *
 * Outputs to the plant: `supply` (water uptake ÷ demand), which drives
 * `waterStatus`, and `nutrient` (root-zone calcium vs need), which scales
 * growth. Mineral time is compressed the same way gem growth is: real
 * cementation and geode growth take centuries; here they take weeks so they
 * can be watched alongside the plant.
 *
 * This file is the model's public face; the code lives in `soil/`: the grid,
 * profiles and state, then one file per phase (water, minerals, nodules, roots),
 * the kernel that runs them and the metrics the views read.
 */

export * from './soil/grid'
export { SOIL_PROFILE_IDS, SOIL_PROFILES, type SoilMineral, type SoilProfileDef, type SoilProfileId } from './soil/profiles'
export { createSoilState, type SoilNodule, type SoilPlant, type SoilState, type SoilWeather } from './soil/state'
export {
  HARDPAN,
  rootField,
  ROOT_SPEED,
  rootSpread,
  rootSystem,
  SEEDLING_ROOT_DEPTH,
  SPECIES_ROOTS,
  type RootFieldResult,
  type RootKind,
  type RootSystemDef,
} from './soil/roots'
export { parentFraction } from './soil/minerals'
export { calciteSolubility, MINERALS, rhizospherePco2, silicaSolubility } from './soil/solution'
export { MAX_NODULE_RADIUS, MAX_NODULES, noduleLabel } from './soil/nodules'
export { cellMoisture, cellSaturation, largestGeode, soilMetrics, type SoilMetrics } from './soil/metrics'
export { CA_NEED, jsSoilKernel, stepSoil, type SoilInputs, type SoilKernel } from './soil/kernel'
// The water phase's rate constants: the ecosystem's shared soil volume (`ecosystem/volume.ts`)
// runs the same physics over a 3D grid, and must use the same numbers to agree with the slice.
export { CA_UPTAKE, DEMAND, DIFF_SOLUTE, DIFF_WATER, EVAP, K_ROOT, WILT } from './soil/water'
