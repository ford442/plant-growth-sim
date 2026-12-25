import { create } from 'zustand'
import { createCrystalState, type CrystalState } from '../simulation/CrystalGrowth'
import { GEMSTONE_PRESETS, type GemstoneId, type GeologyState } from '../simulation/GemstonePresets'
import { advanceCrystal } from '../simulation/clock'
import { useTimeStore } from './timeStore'

export type { GemstoneId, GeologyState }

/**
 * Gem-mode state: the chosen stone, its formation conditions and the growing
 * crystal. A sibling of `simStore` (plants) and `parasiteStore`, not part of
 * either: the crystal reads nothing from the bed or the soil, and nothing in
 * them reads the crystal.
 *
 * It runs on the shared clock like the other stores (`tick` is called from
 * `tickSimulations`, play / pause / speed come from `timeStore`), with its own
 * accumulator and its own constant step (`CRYSTAL_STEP_DAYS`). Pure state only:
 * geometry is derived in the views.
 */
export interface GemState {
  gemstone: GemstoneId
  /** Switch gemstone: loads its formation conditions (or `conditions`, where given) and reseeds the crystal in them. */
  setGemstone: (g: GemstoneId, conditions?: Partial<GeologyState>) => void
  geology: GeologyState
  setGeology: (partial: Partial<GeologyState>) => void
  crystal: CrystalState

  /** Part of a crystal step already owed, in [0, 1); carried between frames by `tick`. */
  clockAccumulator: number
  /** Spend `dt` real seconds on the shared clock. Called from `tickSimulations` only. */
  tick: (dt: number) => void
  /** Replay the current stone from its nucleus (and un-pause, like Reset in the other modes). */
  reset: () => void
}

const defaultGemstone: GemstoneId = 'quartz'

export const useGemStore = create<GemState>((set, get) => ({
  gemstone: defaultGemstone,
  setGemstone: (gemstone, conditions) => {
    const geology = { ...GEMSTONE_PRESETS[gemstone].defaults, ...conditions }
    set({ gemstone, geology, crystal: createCrystalState(gemstone, geology), clockAccumulator: 0 })
  },
  geology: { ...GEMSTONE_PRESETS[defaultGemstone].defaults },
  setGeology: (partial) => set((s) => ({ geology: { ...s.geology, ...partial } })),
  crystal: createCrystalState(defaultGemstone, GEMSTONE_PRESETS[defaultGemstone].defaults),

  clockAccumulator: 0,
  tick: (dt) => {
    const { isPlaying, speed } = useTimeStore.getState()
    const s = get()
    const r = advanceCrystal(s.crystal, s.gemstone, s.geology, s.clockAccumulator, { dt, speed, playing: isPlaying })
    if (r.steps === 0) {
      // paused, or less than one step owed: only the part-step bookkeeping may have moved
      if (r.accumulator !== s.clockAccumulator) set({ clockAccumulator: r.accumulator })
      return
    }
    set({ crystal: r.state, clockAccumulator: r.accumulator })
  },
  reset: () => {
    useTimeStore.getState().play()
    set((s) => ({ crystal: createCrystalState(s.gemstone, s.geology), clockAccumulator: 0 }))
  },
}))
