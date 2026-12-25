/** Parasite mode's lessons, in the parasite chunk. */
import { pm } from '../../i18n/parasite'
import { loaded, type LessonEntry } from '../../lessons/entry'
import { defineLesson } from '../../lessons/types'
import { DEFAULT_CONFIG } from '../../simulation/parasite/model'
import { useLyticStore } from '../../stores/lyticStore'
import { useModeStore } from '../../stores/modeStore'
import { useParasiteStore } from '../../stores/parasiteStore'
import { useTimeStore } from '../../stores/timeStore'

const stores = { parasite: useParasiteStore, lytic: useLyticStore, time: useTimeStore, mode: useModeStore }
type Stores = typeof stores

const t = pm.lessons
const CALM = { alkaline: 0, starvation: 0, heatShock: 0 }
/** The same tissue every time the latency lesson runs. */
const SEED = 42

const at = (name: string) => `[data-lesson="${name}"]`
const run = (s: Stores, scale: 'tissue' | 'sandbox') => {
  s.mode.getState().setScale('parasite', scale)
  s.time.getState().setSpeed(1)
  s.time.getState().play()
}
const world = (s: Stores) => s.parasite.getState().world
const dormant = (s: Stores) => world(s).cysts.some((c) => c.intact && c.bfd.locked)
const calm = (s: Stores) => {
  const { alkaline, starvation, heatShock } = s.parasite.getState().config.stress
  return alkaline === 0 && starvation === 0 && heatShock === 0
}
const entered = (s: Stores, phase: 'attach' | 'vacuole' | 'egress') => s.lytic.getState().lytic.history.includes(phase)

export const latencyLesson = defineLesson(stores, {
  id: 'latency',
  mode: 'parasite',
  ...t.list.latency,
  prepare: (s) => {
    s.parasite.setState({ seed: SEED })
    s.parasite.getState().setConfig({ ...DEFAULT_CONFIG, stress: { ...CALM } })
    s.parasite.getState().setObjective('latentPassage')
    run(s, 'tissue')
  },
  steps: [
    { text: t.latency.invade, waitFor: (s) => world(s).tally.intracellular > 0, timeoutDays: 10 },
    {
      text: t.latency.stress,
      highlight: at('stress'),
      setup: (s) => s.parasite.getState().setStress({ alkaline: 1, starvation: 1 }),
      waitFor: dormant,
      timeoutDays: 20,
    },
    {
      text: t.latency.release,
      highlight: at('stress'),
      setup: (s) => s.parasite.getState().setStress(CALM),
      mark: (s) => world(s).lesionHours,
      waitFor: (s, mark) => calm(s) && world(s).lesionHours - mark >= 24 && dormant(s),
      timeoutDays: 20,
    },
    {
      text: t.latency.suppress,
      highlight: at('immunity'),
      setup: (s) => s.parasite.getState().setConfig({ immunosuppression: 1 }),
      mark: (s) => world(s).tally.reactivations,
      waitFor: (s, mark) => world(s).tally.reactivations > mark,
      timeoutDays: 20,
    },
    { text: t.latency.end },
  ],
})

export const lyticLesson = defineLesson(stores, {
  id: 'lytic',
  mode: 'parasite',
  ...t.list.lytic,
  prepare: (s) => {
    s.lytic.getState().setFlag('deltaPlp1', false)
    s.lytic.getState().setFlag('rng2Loss', false)
    s.lytic.getState().replay()
    run(s, 'sandbox')
  },
  steps: [
    { text: t.lytic.glide, waitFor: (s) => entered(s, 'attach'), timeoutDays: 8 },
    { text: t.lytic.invade, waitFor: (s) => entered(s, 'vacuole'), timeoutDays: 10 },
    { text: t.lytic.replicate, waitFor: (s) => entered(s, 'egress'), timeoutDays: 35 },
    { text: t.lytic.egress, waitFor: (s) => s.lytic.getState().lytic.phase === 'lysed', timeoutDays: 8 },
    {
      text: t.lytic.knockout,
      highlight: at('plp1'),
      setup: (s) => s.lytic.getState().setFlag('deltaPlp1', true),
      waitFor: (s) => s.lytic.getState().lytic.phase === 'trapped',
      timeoutDays: 40,
    },
    { text: t.lytic.end },
  ],
})

export const PARASITE_LESSON_LIST: LessonEntry[] = [loaded(latencyLesson), loaded(lyticLesson)]
