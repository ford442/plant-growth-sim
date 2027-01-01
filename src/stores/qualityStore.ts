import { create } from 'zustand'
import { stepTierLadder } from '../rendering/lod/adaptiveLod'
import { DEFAULT_QUALITY, QUALITY_TARGET_FPS, QUALITY_TIERS, governedTiers, qualityFromSearch, type QualityTier } from '../rendering/quality'

/**
 * Times a tier may be stepped down from before the governor stops going back up to it. A
 * display capped at 60 fps cannot show how much headroom a cheaper tier has, so without a
 * limit a device that only manages the cheaper one would swap between the two for ever,
 * rebuilding the plant meshes each time.
 */
export const MAX_DROPS = 2

export interface QualityState {
  quality: QualityTier
  /** The governor moves the tier; off when `?quality=` pins one. */
  auto: boolean
  /** `ultra` was asked for. The governor then starts there, and may still step down from it. */
  ultra: boolean
  setUltra: (on: boolean) => void
  /** Evidence carried between samples (`stepTierLadder`). */
  lowSeconds: number
  highSeconds: number
  /** How often each tier has been given up. */
  drops: Partial<Record<QualityTier, number>>
  /** One measured frame rate, over about a second of continuous rendering. */
  sample: (fps: number) => void
}

const pinned = typeof window === 'undefined' ? null : qualityFromSearch(window.location.search)

export const useQualityStore = create<QualityState>((set, get) => ({
  quality: pinned ?? DEFAULT_QUALITY,
  auto: pinned === null,
  ultra: pinned === 'ultra',
  setUltra: (ultra) => set({ ultra, quality: ultra ? 'ultra' : 'high', lowSeconds: 0, highSeconds: 0, drops: {} }),
  lowSeconds: 0,
  highSeconds: 0,
  drops: {},
  sample: (fps) => {
    const { auto, ultra, quality, lowSeconds, highSeconds, drops } = get()
    if (!auto) return
    const step = stepTierLadder(governedTiers(ultra), { tier: quality, fps, targetFps: QUALITY_TARGET_FPS, lowSeconds, highSeconds })
    const counters = { lowSeconds: step.lowSeconds, highSeconds: step.highSeconds }
    const next = step.nextTier
    if (!next) set(counters)
    else if (QUALITY_TIERS.indexOf(next) < QUALITY_TIERS.indexOf(quality)) {
      set({ ...counters, quality: next, drops: { ...drops, [quality]: (drops[quality] ?? 0) + 1 } })
    } else set((drops[next] ?? 0) < MAX_DROPS ? { ...counters, quality: next } : counters)
  },
}))
