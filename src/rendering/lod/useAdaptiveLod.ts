import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { stepAdaptiveLod, type LodTier } from './adaptiveLod'

const TARGET_FPS = 60

/** The parts of a view store the governor reads and drives. */
export interface AdaptiveLodState {
  lodTier: LodTier
  lodAuto: boolean
  stepLodTier: (tier: LodTier) => void
}

/** Steps a view's LOD tier from the measured frame rate, once a second (`adaptiveLod.ts` has the rules). */
export function useAdaptiveLod(store: { getState: () => AdaptiveLodState }): void {
  const sample = useRef({ seconds: 0, frames: 0, hitch: false, low: 0, high: 0 })
  useFrame((_, dt) => {
    const w = sample.current
    w.seconds += dt
    w.frames++
    // a hidden tab or a long stall is not evidence about the GPU
    if (dt > 0.5) w.hitch = true
    if (w.seconds < 1) return
    const fps = w.frames / w.seconds
    const polluted = w.hitch
    w.seconds = 0
    w.frames = 0
    w.hitch = false
    const { lodAuto, lodTier, stepLodTier } = store.getState()
    if (!lodAuto || polluted) return
    const step = stepAdaptiveLod({ tier: lodTier, fps, targetFps: TARGET_FPS, lowSeconds: w.low, highSeconds: w.high })
    w.low = step.lowSeconds
    w.high = step.highSeconds
    if (step.nextTier) stepLodTier(step.nextTier)
  })
}
