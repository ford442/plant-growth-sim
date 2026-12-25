import { create } from 'zustand'
import { specimenPolyhedron } from '../simulation/CrystalGrowth'
import type { Polyhedron } from '../simulation/CrystalHabit'
import { gemAppearance } from '../simulation/GemOptics'
import { GEMSTONE_PRESETS, type GemstoneId } from '../simulation/GemstonePresets'
import { CUT_DESIGNS, cutPolyhedron, type CutId, type CutParams } from '../simulation/lapidary/cuts'
import { bestOrientation, fitCut, placeCut, type CutFit, type CutOrientation, type OrientationPlan } from '../simulation/lapidary/fit'
import { gradeCut, gradeStone, orientationWorth, type CutQuality, type StoneGrade } from '../simulation/lapidary/grade'
import { useGemStore } from './gemStore'

/** The stone as it would be cut now. */
export interface CutStone {
  /** The crystal it is cut from, mm. */
  rough: Polyhedron
  gemstone: GemstoneId
  cut: CutId
  params: CutParams
  /** In the design's unit frame. */
  design: Polyhedron
  fit: CutFit
  /** The same stone in the crystal's frame, mm. */
  placed: Polyhedron
  grade: StoneGrade
}

/**
 * The lapidary bench: which cut, at what proportions, which way round in the crystal, and what that
 * makes of it. Part of the gem chunk.
 *
 * It never ticks: cutting is an edit, not a process. Every action works the stone out again from
 * the crystal as it stands in `gemStore`; when the crystal itself changes (it may be growing while
 * you look), the open Cut view asks for that with `refit`. Tracing the light is the one slow part
 * (tens of ms) and depends on the proportions and the material alone, so it is asked for
 * separately (`measure`), once a slider has come to rest.
 */
export interface LapidaryState {
  cut: CutId
  params: CutParams
  orientation: CutOrientation
  /** What the search last chose, until the orientation is changed by hand. */
  plan: OrientationPlan | null
  stone: CutStone | null
  /** `null` while it has not been traced at these proportions yet. */
  quality: CutQuality | null

  /** Out of the crystal and table up, instead of inside the ghosted rough. */
  finished: boolean
  /** Turn it under a moving lamp. */
  turntable: boolean

  setCut: (cut: CutId) => void
  setParams: (partial: Partial<CutParams>) => void
  setOrientation: (partial: Partial<CutOrientation>) => void
  orientBest: () => void
  refit: () => void
  measure: () => void
  setView: (partial: Partial<Pick<LapidaryState, 'finished' | 'turntable'>>) => void
}

export const useLapidaryStore = create<LapidaryState>((set, get) => {
  /** Work the stone out at this orientation, or at the best one. */
  const work = (cut: CutId, params: CutParams, orientation: CutOrientation | 'best'): Partial<LapidaryState> => {
    const { gemstone, crystal, geology } = useGemStore.getState()
    const def = GEMSTONE_PRESETS[gemstone]
    const last = get()
    const sameCut = last.stone?.cut === cut && last.stone.params === params
    const design = sameCut ? last.stone!.design : cutPolyhedron(cut, params)
    const rough = specimenPolyhedron(def, crystal.h)

    let fit: CutFit
    let plan = last.plan
    if (orientation === 'best') {
      const best = bestOrientation(rough, design, orientationWorth(def, cut, gemAppearance(def, crystal, geology), design))
      fit = best.fit
      plan = best.plan
    } else fit = fitCut(rough, design, orientation)

    const placed = placeCut(design, fit)
    const grade = gradeStone(def, crystal, geology, cut, fit, design, placed)
    return {
      cut,
      params,
      orientation: fit.orientation,
      plan,
      stone: { rough, gemstone, cut, params, design, fit, placed, grade },
      quality: sameCut && last.stone?.gemstone === gemstone ? last.quality : null,
    }
  }

  return {
    cut: 'roundBrilliant',
    params: CUT_DESIGNS.roundBrilliant.defaults,
    orientation: { tilt: 0, azimuth: 0, spin: 0 },
    plan: null,
    stone: null,
    quality: null,
    finished: false,
    turntable: true,

    // a new design wants its own way round, unless the cutter has already chosen one
    setCut: (cut) => set((s) => work(cut, CUT_DESIGNS[cut].defaults, s.stone && !s.plan ? s.orientation : 'best')),
    setParams: (partial) => set((s) => work(s.cut, { ...s.params, ...partial }, s.orientation)),
    setOrientation: (partial) => set((s) => ({ ...work(s.cut, s.params, { ...s.orientation, ...partial }), plan: null })),
    orientBest: () => set((s) => work(s.cut, s.params, 'best')),
    refit: () => {
      const { stone, cut, params, orientation } = get()
      set(work(cut, params, stone?.gemstone === useGemStore.getState().gemstone ? orientation : 'best'))
    },
    measure: () => {
      const { stone, quality } = get()
      if (!stone || quality) return
      set({ quality: gradeCut(GEMSTONE_PRESETS[stone.gemstone], stone.cut, stone.params, stone.design) })
    },
    setView: (partial) => set(partial),
  }
})
