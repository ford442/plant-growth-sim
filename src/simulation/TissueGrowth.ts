/**
 * Stem tissue growth — the pure model behind the Cellular view.
 *
 * A stem cross-section is modelled as a handful of *radial files* of cells,
 * each running pith → xylem → cambium → phloem → cortex → epidermis. That is how
 * real wood is organised: the vascular cambium divides periclinally (the new
 * wall runs parallel to the stem surface), the inner daughter differentiates
 * into xylem (wood) and the outer daughter into phloem, so every cell in a
 * radial file is a descendant of one cambial initial.
 *
 *   cambial cell ──G1─S─G2─mitosis──► two daughters ──► one stays cambial,
 *                                      the other leaves as xylem (inside)
 *                                      or, every few divisions, phloem (outside)
 *
 * Three things respond to weather, and they respond differently:
 *   - *division* needs turgor, warmth and photosynthate (carbon), and stops at a
 *     G2/M checkpoint when any of them is missing;
 *   - *cell enlargement* is driven by turgor alone and is the most drought
 *     sensitive process, so a mild water deficit gives small cells first;
 *   - *wall maturation* (lignification) just needs warmth, so drought-stunted
 *     cells still harden — narrow, dense latewood-like rings.
 *
 * Time is the shared simulation clock in days. A growth ring is one season. While a climate
 * runs that is a year of its calendar ({@link TissueSeason}); under hand-set weather, which has
 * no seasons, it is a stand-in of `SEASON_DAYS`: big thin-walled earlywood cells (with wide vessels in
 * ring-porous species) first, small thick-walled latewood fibres last, then a
 * dormant gap in which the cambium rests and the ring boundary forms.
 *
 * Everything here is plain data in / plain data out (no Three.js, no store):
 * `stepTissue` never mutates its input. The view lays the files out each frame
 * with `layoutFile` and paints the stem disc from `ringProfile`.
 *
 * The step lives here. `tissue/` has the data it works on (`state`, `species`,
 * `cycle`) and the read-only layout the view draws (`layout`); all of it is
 * re-exported, so this file is the model's public face.
 */

import * as cycle from './tissue/cycle'
import * as math from './tissue/math'
import { tissueSpecies, type TissueSpecies } from './tissue/species'
import type { RadialFile, RingRecord, TissueCell, TissueCellKind, TissueCellVariant, TissueSeason, TissueState } from './tissue/state'

export * from './tissue/layout'
export * from './tissue/species'
export * from './tissue/state'
export {
  CAMBIAL_SIZE,
  cambialSizeAt,
  cellPlateProgress,
  currentRing,
  CYCLE,
  cyclePhase,
  DORMANT_FRACTION,
  earlywoodness,
  isDormant,
  isMitotic,
  isResting,
  SEASON_DAYS,
  seasonIndex,
  seasonPhase,
  type CyclePhase,
} from './tissue/cycle'
export { smoothstep } from './tissue/math'

// Bound to locals: under a module transform that reads imports as live properties (Vite's, which the
// tests and benchmarks run on) an import used inside a per-cell loop costs a property read each time.
const { CAMBIAL_SIZE, cambialSizeAt, currentRing, CYCLE, earlywoodness, isDormant, isResting, SEASON_DAYS, seasonIndex } = cycle
const { clamp01, smoothstep } = math

// ---------------------------------------------------------------------------
// Constants (µm unless noted)
// ---------------------------------------------------------------------------

/** Radial files simulated and drawn. Each is a column of cells of one lineage. */
export const FILE_COUNT = 8
/** Longest slice integrated at once, so big frames cannot skip a whole cell cycle. */
const SUBSTEP_DAYS = 0.1

/** Tangential width of one file. Cells in a file share it. */
export const FILE_WIDTH = 19

/** Newest xylem cells kept per file; older wood is folded into the ring record. */
export const WINDOW_CELLS = 26
/** Conducting phloem kept per file; older phloem is crushed into the bark. */
export const PHLOEM_KEEP = 4

export interface TissueInputs {
  temperature: number // °C
  light: number // 0–1
  /** Plant water status, 0 (wilted) – 1 (turgid). */
  water: number
  /** The climate's season, if there is one. */
  season?: TissueSeason | null
}

const newRing = (index: number): RingRecord => ({
  index,
  width: 0,
  earlyWidth: 0,
  cells: 0,
  births: 0,
  stress: 0,
})

export function createTissueState(species: string = 'sunflower', seed = 20260820): TissueState {
  const sp = tissueSpecies(species)
  const files: RadialFile[] = []
  for (let i = 0; i < FILE_COUNT; i++) {
    const f: RadialFile = {
      xylem: [],
      cambium: { cycle: 0, size: CAMBIAL_SIZE / 2 },
      phloem: [],
      retired: 0,
      retiredSize: 0,
      sincePhloem: 0,
      pace: 1,
      rng: (seed + Math.imul(i + 1, 0x9e3779b9)) >>> 0 || 1,
    }
    // Stagger the files so divisions are spread through time, not a metronome.
    f.cambium.cycle = nextRand(f) * (CYCLE.M_START - 0.02)
    f.cambium.size = cambialSizeAt(f.cambium.cycle)
    f.sincePhloem = Math.floor(nextRand(f) * sp.xylemPerPhloem)
    f.pace = 0.9 + nextRand(f) * 0.2
    // Primary phloem laid down before secondary growth begins.
    f.phloem.push(makeCell('phloem', 'companion', 5, 5, 0, false, nextRand(f), 1))
    f.phloem.push(makeCell('phloem', 'sieve', 8, 8, 0, false, nextRand(f), 1))
    files.push(f)
  }
  return { t: 0, files, rings: [newRing(0)], divisions: 0, calendar: null, ringOffset: 0 }
}

// ---------------------------------------------------------------------------
// Environment response
// ---------------------------------------------------------------------------

export type LimitingFactor = 'none' | 'water' | 'cold' | 'heat' | 'dark'

export interface CambialResponse {
  /** Warmth, 0–1: cambium is essentially shut below ~2 °C and above ~40 °C. */
  temp: number
  /** Photosynthate supply, 0–1 (reserves keep a floor under darkness). */
  carbon: number
  /** Turgor gate on *division*, 0–1. */
  water: number
  /** Turgor gate on cell *enlargement*, 0–1 — stricter than division. */
  expansion: number
  /** Overall cell-cycle speed multiplier: temp × carbon × water. */
  activity: number
  /** What is holding growth back the most (`none` when nothing is below 75%). */
  limiting: LimitingFactor
}

/** Below this activity cells stop at a checkpoint instead of cycling. */
export const ARREST_ACTIVITY = 0.06

export function cambialResponse(env: TissueInputs): CambialResponse {
  const temp =
    smoothstep(2, 16, env.temperature) * (1 - smoothstep(30, 42, env.temperature))
  const light = clamp01(env.light)
  const carbon = 0.35 + 0.65 * light
  const water = smoothstep(0.12, 0.5, env.water)
  const expansion = smoothstep(0.2, 0.75, env.water)

  // Compare the *physiological* limit of each driver (light rescaled so a dark
  // sky counts as fully limiting even though reserves keep some growth going).
  let limiting: LimitingFactor = 'none'
  let worst = 0.75
  if (water < worst) {
    worst = water
    limiting = 'water'
  }
  if (temp < worst) {
    worst = temp
    limiting = env.temperature < 22 ? 'cold' : 'heat'
  }
  if (light < worst) {
    limiting = 'dark'
  }
  return { temp, carbon, water, expansion, activity: temp * carbon * water, limiting }
}

export type TissueStatusId = 'active' | 'slowed' | 'arrested' | 'dormant'

export interface TissueStatus {
  id: TissueStatusId
  limiting: LimitingFactor
  response: CambialResponse
}

export function tissueStatus(state: TissueState, env: TissueInputs): TissueStatus {
  const response = cambialResponse(env)
  let id: TissueStatusId
  if (isResting(state)) id = 'dormant'
  else if (response.activity < ARREST_ACTIVITY) id = 'arrested'
  else if (response.activity < 0.6 || response.limiting !== 'none') id = 'slowed'
  else id = 'active'
  return { id, limiting: response.limiting, response }
}

// ---------------------------------------------------------------------------
// Stepping
// ---------------------------------------------------------------------------

const EXPAND_DAYS = 2.4
const MATURE_DAYS = 6
/** Enlargement stops once this fraction of maturation is done (the wall sets). */
const WALL_LOCK = 0.6
const PHLOEM_EXPAND_DAYS = 1.6
const PHLOEM_MATURE_DAYS = 4
/** Share of normal speed at which a cell already in mitosis finishes when conditions turn bad. */
const MITOSIS_FINISH_RATE = 0.6
/** …and the creep from S towards the G2/M checkpoint, where cells then wait. */
const CHECKPOINT_CREEP_RATE = 0.25

interface StepContext {
  sp: TissueSpecies
  resp: CambialResponse
  dormant: boolean
  early: number
  ring: number
  rings: RingRecord[]
  divisions: number
}

/**
 * Advances the tissue by `days`. Pure: returns a new state and leaves `state`
 * (and every cell reachable from it) untouched, so it is safe to freeze.
 */
export function stepTissue(
  state: TissueState,
  species: string,
  env: TissueInputs,
  days: number,
): TissueState {
  if (!(days > 0)) return state
  const sp = tissueSpecies(species)

  // Working copy: arrays are cloned, and any cell that changes is *replaced*,
  // so mature cells stay shared with the previous state.
  const files = state.files.map(cloneFile)
  const ctx: StepContext = {
    sp,
    resp: cambialResponse(env),
    dormant: false,
    early: 1,
    ring: 0,
    rings: state.rings.slice(),
    divisions: state.divisions,
  }

  let t = state.t
  const calendar = env.season ?? null
  let ringOffset = state.ringOffset
  // a winter has passed since the last step: the climate's ring count moves on by one
  const turn = calendar && state.calendar && calendar.year > state.calendar.year ? 1 : 0
  const calendarRing = currentRing(state) + turn
  let remaining = days
  while (remaining > 1e-9) {
    const h = Math.min(remaining, SUBSTEP_DAYS)
    t += h
    remaining -= h

    // the climate's rings are held still against the stand-in seasons `t` goes on counting
    if (calendar) ringOffset = calendarRing - seasonIndex(t)
    const ring = ringOffset + seasonIndex(t)
    while (ctx.rings.length <= ring) ctx.rings.push(newRing(ctx.rings.length))
    const phase = calendar ? calendar.phase : (t - seasonIndex(t) * SEASON_DAYS) / SEASON_DAYS
    ctx.ring = ring
    ctx.dormant = calendar ? calendar.dormant : isDormant(phase)
    ctx.early = earlywoodness(phase)

    for (const f of files) stepFile(f, ctx, h)
  }

  return { t, files, rings: ctx.rings, divisions: ctx.divisions, calendar, ringOffset }
}

function cloneFile(f: RadialFile): RadialFile {
  return { ...f, xylem: f.xylem.slice(), phloem: f.phloem.slice(), cambium: { ...f.cambium } }
}

function stepFile(f: RadialFile, ctx: StepContext, h: number): void {
  const { sp, resp } = ctx

  // --- cambium: cell cycle with a G2/M checkpoint --------------------------
  const c = f.cambium
  const permissive = !ctx.dormant && resp.activity >= ARREST_ACTIVITY
  let rate = 0
  let cap = Infinity
  if (permissive) {
    rate = resp.activity
  } else if (c.cycle >= CYCLE.M_START) {
    rate = MITOSIS_FINISH_RATE // mitosis cannot be abandoned half way
  } else if (c.cycle >= CYCLE.G1_END) {
    rate = CHECKPOINT_CREEP_RATE // finish S/G2, then wait at the checkpoint
    cap = CYCLE.M_START - 1e-3
  } // else: G1 arrest, no progress
  c.cycle = Math.min(c.cycle + (h / sp.cycleDays) * rate * f.pace, cap)
  c.size = cambialSizeAt(c.cycle)
  if (c.cycle >= 1) divide(f, ctx)

  // --- differentiating xylem and phloem ------------------------------------
  const tempGate = 0.3 + 0.7 * resp.temp
  for (let i = 0; i < f.xylem.length; i++) {
    const x = f.xylem[i]
    if (x.maturity < 1) f.xylem[i] = advanceCell(x, h, EXPAND_DAYS, MATURE_DAYS, resp.expansion, tempGate)
  }
  for (let i = 0; i < f.phloem.length; i++) {
    const p = f.phloem[i]
    if (p.maturity < 1) f.phloem[i] = advanceCell(p, h, PHLOEM_EXPAND_DAYS, PHLOEM_MATURE_DAYS, resp.expansion, tempGate)
  }
}

function advanceCell(
  cell: TissueCell,
  h: number,
  expandDays: number,
  matureDays: number,
  turgorGate: number,
  tempGate: number,
): TissueCell {
  const expand =
    cell.maturity < WALL_LOCK ? Math.min(1, cell.expand + (h / expandDays) * turgorGate) : cell.expand
  const maturity = Math.min(1, cell.maturity + (h / matureDays) * tempGate)
  const size = cell.birthSize + (cell.target - cell.birthSize) * smoothstep(0, 1, expand)
  return { ...cell, expand, maturity, size }
}

/** Periclinal division: one daughter stays cambial, the other leaves as xylem or phloem. */
function divide(f: RadialFile, ctx: StepContext): void {
  const { sp, resp } = ctx
  const half = CAMBIAL_SIZE / 2
  ctx.divisions++
  f.sincePhloem++

  if (f.sincePhloem >= sp.xylemPerPhloem) {
    f.sincePhloem = 0
    const sieve = nextRand(f) < 0.6
    const target = (sieve ? 9 : 5.5) * (0.9 + 0.2 * nextRand(f))
    f.phloem.unshift(
      makeCell('phloem', sieve ? 'sieve' : 'companion', half, target, ctx.ring, ctx.early > 0.5, nextRand(f), 0),
    )
    while (f.phloem.length > PHLOEM_KEEP) f.phloem.pop()
  } else {
    const vessel = nextRand(f) < lerp(sp.vesselLate, sp.vesselEarly, ctx.early)
    const base = lerp(sp.lateSize, sp.earlySize, ctx.early) * (0.9 + 0.2 * nextRand(f))
    f.xylem.push(
      makeCell('xylem', vessel ? 'vessel' : 'fibre', half, vessel ? base * sp.vesselScale : base, ctx.ring, ctx.early > 0.5, nextRand(f), 0),
    )
    const rec = ctx.rings[ctx.ring]
    ctx.rings[ctx.ring] = { ...rec, births: rec.births + 1, stress: rec.stress + (1 - resp.expansion) }
    while (f.xylem.length > WINDOW_CELLS) retire(f, ctx)
  }

  // Carry the overshoot into the next cycle so the division rate does not depend
  // on the step size, plus a little zero-mean jitter so files that were arrested
  // together (dormancy, drought) do not all divide in lock step on release.
  const carry = Math.min(f.cambium.cycle - 1, 0.1)
  const cycle = Math.max(0, carry + (nextRand(f) - 0.5) * 0.04)
  f.cambium = { cycle, size: cambialSizeAt(cycle) }
}

/** The oldest wood leaves the window; its thickness moves into the ring record. */
function retire(f: RadialFile, ctx: StepContext): void {
  const old = f.xylem.shift()!
  f.retired++
  f.retiredSize += old.size
  const rec = ctx.rings[old.ring]
  ctx.rings[old.ring] = {
    ...rec,
    width: rec.width + old.size,
    earlyWidth: rec.earlyWidth + (old.early ? old.size : 0),
    cells: rec.cells + 1,
  }
}

function makeCell(
  kind: TissueCellKind,
  variant: TissueCellVariant,
  birthSize: number,
  target: number,
  ring: number,
  early: boolean,
  tone: number,
  maturity: number,
): TissueCell {
  // Pre-formed (maturity 1) cells start fully grown; a cell never shrinks below
  // the size it was born at (late fibres are simply the ones that barely swell).
  const done = maturity >= 1
  const final = Math.max(target, birthSize)
  return {
    kind,
    variant,
    size: done ? final : birthSize,
    birthSize: done ? final : birthSize,
    target: final,
    expand: done ? 1 : 0,
    maturity,
    ring,
    early,
    tone,
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** mulberry32 on the file's own state. Only ever called on a working copy. */
function nextRand(f: { rng: number }): number {
  f.rng = (f.rng + 0x6d2b79f5) >>> 0
  let t = f.rng
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
