/** Gem mode's lessons, in the gem chunk. */
import { gm } from '../../i18n/gem'
import { loaded, type LessonEntry } from '../../lessons/entry'
import { defineLesson } from '../../lessons/types'
import { gemAppearance } from '../../simulation/GemOptics'
import { GEMSTONE_PRESETS } from '../../simulation/GemstonePresets'
import { useGemStore } from '../../stores/gemStore'
import { useModeStore } from '../../stores/modeStore'
import { useTimeStore } from '../../stores/timeStore'

const stores = { gem: useGemStore, time: useTimeStore, mode: useModeStore }
type Stores = typeof stores

const t = gm.lessons
const SLOW = 1.12
const FAST = 2.2
/** Inclusion load that reads as a cloud. */
const CLOUD = 0.5

const inclusions = (s: Stores) => {
  const { gemstone, crystal, geology } = s.gem.getState()
  return gemAppearance(GEMSTONE_PRESETS[gemstone], crystal, geology).inclusions
}
const saturate = (s: Stores, saturation: number) => s.gem.getState().setGeology({ saturation })
const age = (s: Stores) => s.gem.getState().crystal.age

export const inclusionsLesson = defineLesson(stores, {
  id: 'inclusions',
  mode: 'gem',
  ...t.list.inclusions,
  prepare: (s) => {
    s.gem.getState().setGemstone('emerald', { saturation: SLOW })
    s.mode.getState().setScale('gem', 'crystal')
    s.time.getState().setSpeed(1)
    s.time.getState().play()
  },
  steps: [
    {
      text: t.inclusions.slow,
      highlight: '[data-lesson="saturation"]',
      setup: (s) => saturate(s, SLOW),
      mark: age,
      waitFor: (s, mark) => age(s) - mark >= 1 && inclusions(s) < 0.4,
      timeoutDays: 3,
    },
    {
      text: t.inclusions.fast,
      highlight: '[data-lesson="saturation"]',
      setup: (s) => saturate(s, FAST),
      waitFor: (s) => inclusions(s) >= CLOUD,
      timeoutDays: 6,
    },
    {
      text: t.inclusions.again,
      highlight: '[data-lesson="saturation"]',
      setup: (s) => saturate(s, SLOW),
      mark: age,
      waitFor: (s, mark) => s.gem.getState().geology.saturation < 1.35 && age(s) - mark >= 2 && inclusions(s) >= CLOUD,
      timeoutDays: 4,
    },
    { text: t.inclusions.end },
  ],
})

export const GEM_LESSON_LIST: LessonEntry[] = [loaded(inclusionsLesson)]
