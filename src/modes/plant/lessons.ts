/**
 * Plant mode's lessons. Loaded when one is started. Setups and predicates read and write the
 * stores they are handed and nothing else; `lessons.test.ts` runs each one against the pure sim.
 */
import { plantFactors } from '../../explain/plantNow'
import { m } from '../../i18n'
import { defineLesson, type Lesson, type LessonStepSpec } from '../../lessons/types'
import { createPlantSession } from '../../simulation/plantSession'
import type { SoilProfileId } from '../../simulation/SoilField'
import type { LimitingFactor } from '../../simulation/physiology'
import type { SpeciesId } from '../../simulation/species'
import { useModeStore } from '../../stores/modeStore'
import { usePlantViewStore } from '../../stores/plantViewStore'
import { useSimStore, type WeatherState } from '../../stores/simStore'
import { useTimeStore } from '../../stores/timeStore'
import type { PlantLessonId } from './lessonList'

const stores = { sim: useSimStore, time: useTimeStore, mode: useModeStore, view: usePlantViewStore }
type Stores = typeof stores

/** Nothing short: a sunflower's optimum, moist air and soil, a breeze. */
const GOOD: WeatherState = { temperature: 24, humidity: 0.7, light: 0.9, precipitation: 4, wind: 1 }
/** A drying spell. */
const DRY: WeatherState = { temperature: 32, humidity: 0.45, light: 0.95, precipitation: 0, wind: 6 }

/** A new bed of plants in hand-set weather, running at 1 day per second. */
function freshBed(s: Stores, species: SpeciesId, soilProfile: SoilProfileId, weather: WeatherState) {
  const origin = { species, soilProfile, weather: { ...weather } }
  s.sim.getState().load({ ...createPlantSession(origin), journal: { origin, events: [] }, clockAccumulator: 0 })
  s.view.setState({ historyDay: null })
  s.time.getState().setSpeed(1)
  s.time.getState().play()
}

const set = (s: Stores, partial: Partial<WeatherState>) => s.sim.getState().setWeather(partial)
const limiting = (s: Stores, factor: LimitingFactor) => plantFactors(s.sim.getState()).limiting === factor
const at = (name: string) => `[data-lesson="${name}"]`
const t = m.lessons

const liebigSteps: LessonStepSpec<Stores>[] = [
  { text: t.liebig.all, highlight: at('limiting'), setup: (s) => set(s, GOOD), waitFor: (s) => limiting(s, 'none'), timeoutDays: 5 },
  { text: t.liebig.cold, highlight: at('temperature'), setup: (s) => set(s, { temperature: 4 }), waitFor: (s) => limiting(s, 'cold'), timeoutDays: 1 },
  { text: t.liebig.heat, highlight: at('temperature'), setup: (s) => set(s, { temperature: 38 }), waitFor: (s) => limiting(s, 'heat'), timeoutDays: 1 },
  { text: t.liebig.dark, highlight: at('light'), setup: (s) => set(s, { temperature: 24, light: 0.1 }), waitFor: (s) => limiting(s, 'dark'), timeoutDays: 1 },
  { text: t.liebig.wind, highlight: at('wind'), setup: (s) => set(s, { light: 0.9, wind: 15 }), waitFor: (s) => limiting(s, 'wind'), timeoutDays: 1 },
  { text: t.liebig.dry, highlight: at('humidity'), setup: (s) => set(s, { wind: 1, humidity: 0.1 }), waitFor: (s) => limiting(s, 'drought'), timeoutDays: 1 },
  {
    text: t.liebig.calcium,
    highlight: at('soil'),
    setup: (s) => {
      set(s, { humidity: 0.7, precipitation: 20 })
      s.sim.getState().setSoilProfile('volcanic')
      s.mode.getState().setScale('plant', 'roots')
    },
    waitFor: (s) => s.sim.getState().soilProfile === 'volcanic' && limiting(s, 'nutrient'),
    timeoutDays: 8,
  },
  {
    text: t.liebig.season,
    highlight: at('manual'),
    setup: (s) => {
      s.sim.getState().replantFocus('oak')
      s.sim.getState().setClimate({ manual: false })
      s.mode.getState().setScale('plant', 'architecture')
    },
    waitFor: (s) => limiting(s, 'dormant'),
    timeoutDays: 2,
  },
  { text: t.liebig.end, highlight: at('limiting') },
]

const liebig = defineLesson(stores, {
  id: 'liebig',
  mode: 'plant',
  ...t.plantList.liebig,
  prepare: (s) => {
    freshBed(s, 'sunflower', 'loam', GOOD)
    s.mode.getState().setScale('plant', 'architecture')
  },
  steps: liebigSteps,
})

const soilWater = defineLesson(stores, {
  id: 'soilWater',
  mode: 'plant',
  ...t.plantList.soilWater,
  prepare: (s) => {
    freshBed(s, 'sunflower', 'loam', { ...GOOD, temperature: 26, precipitation: 6 })
    s.mode.getState().setScale('plant', 'roots')
    s.view.getState().setSoilOverlay('uptake')
    s.view.getState().setSoilFlow(true)
  },
  steps: [
    {
      text: t.soilWater.watch,
      highlight: at('supply'),
      mark: (s) => s.sim.getState().age,
      waitFor: (s, mark) => s.sim.getState().age - mark >= 2,
      timeoutDays: 3,
    },
    {
      text: t.soilWater.dryLoam,
      highlight: at('rain'),
      setup: (s) => set(s, DRY),
      waitFor: (s) => s.sim.getState().soil.supply < 0.7,
      timeoutDays: 60,
    },
    {
      text: t.soilWater.rain,
      highlight: at('rain'),
      setup: (s) => set(s, { precipitation: 8, temperature: 26, humidity: 0.6, wind: 2 }),
      waitFor: (s) => s.sim.getState().soil.supply >= 0.9,
      timeoutDays: 8,
    },
    {
      text: t.soilWater.volcanic,
      highlight: at('soil'),
      setup: (s) => {
        s.sim.getState().setSoilProfile('volcanic')
        set(s, DRY)
      },
      waitFor: (s) => s.sim.getState().soilProfile === 'volcanic' && s.sim.getState().soil.supply < 0.7,
      timeoutDays: 80,
    },
    { text: t.soilWater.end, highlight: at('supply') },
  ],
})

/** A ring is narrow if it is under this share of the first. */
const NARROW = 0.75

const rings = defineLesson(stores, {
  id: 'rings',
  mode: 'plant',
  ...t.plantList.rings,
  prepare: (s) => {
    freshBed(s, 'oak', 'loam', { temperature: 19, humidity: 0.7, light: 0.9, precipitation: 4, wind: 1 })
    s.mode.getState().setScale('plant', 'cellular')
  },
  steps: [
    {
      text: t.rings.first,
      setup: (s) => set(s, { temperature: 19, humidity: 0.7, light: 0.9, precipitation: 4, wind: 1 }),
      waitFor: (s) => s.sim.getState().tissue.rings.length >= 2,
      timeoutDays: 30,
    },
    {
      text: t.rings.cold,
      highlight: at('temperature'),
      setup: (s) => set(s, { temperature: 9 }),
      // the ring being laid down when the step began, or a later one, once it has closed
      mark: (s) => s.sim.getState().tissue.rings.length - 1,
      waitFor: (s, mark) => {
        const { rings: all } = s.sim.getState().tissue
        return all.slice(mark, -1).some((r) => r.width < NARROW * all[0].width)
      },
      timeoutDays: 60,
    },
    { text: t.rings.end },
  ],
})

export const PLANT_LESSONS: Record<PlantLessonId, Lesson> = { liebig, soilWater, rings }
