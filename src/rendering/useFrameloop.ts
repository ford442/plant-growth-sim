import { useEffect } from 'react'
import { useDisplayStore } from '../stores/displayStore'
import { useGemStore } from '../stores/gemStore'
import { useGemViewStore } from '../stores/gemViewStore'
import { useModeStore } from '../stores/modeStore'
import { usePlantViewStore } from '../stores/plantViewStore'
import { useQualityStore } from '../stores/qualityStore'
import { useRendererStore } from '../stores/rendererStore'
import { useSimStore } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import { useRenderDemand, wake, wakeOnChange } from './renderDemand'

/** The `<Canvas frameloop>` for this moment (`renderDemand.ts`). Use once, in the shell. */
export function useFrameloop(): 'always' | 'demand' {
  const playing = useTimeStore((s) => s.isPlaying)
  const awake = useRenderDemand((s) => s.awake)
  useEffect(() => {
    // none of these is written while the clock is paused unless something really changed
    const off = wakeOnChange(useSimStore, useGemStore, useTimeStore, useModeStore, usePlantViewStore, useGemViewStore, useRendererStore, useQualityStore, useDisplayStore)
    window.addEventListener('resize', wake)
    wake()
    return () => {
      off()
      window.removeEventListener('resize', wake)
    }
  }, [])
  return playing || awake ? 'always' : 'demand'
}
