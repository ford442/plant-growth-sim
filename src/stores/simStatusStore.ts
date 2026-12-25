import { create } from 'zustand'
import type { SoilBackendId } from '../simulation/ecosystem/soilKernel'

/** Where the plant session runs and what steps its soil: for the readout in the sidebar. */
export interface SimStatus {
  where: 'starting' | 'worker' | 'page'
  soil: SoilBackendId
  /** Frames come through shared memory (only on a cross-origin isolated page) rather than transferred. */
  shared: boolean
  /** Why it runs on the page, if it was meant to run in a worker. */
  note: string | null
}

export const useSimStatusStore = create<SimStatus>(() => ({ where: 'page', soil: 'js', shared: false, note: null }))
