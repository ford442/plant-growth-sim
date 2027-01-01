/**
 * Plant mode's lessons. Loaded when one is started. Setups and predicates read and write the
 * stores they are handed and nothing else; `lessons.test.ts` runs each one against the pure sim.
 */
import { leafReading } from './leaf/reading'
import { plantFactors } from '../../explain/plantNow'
import { m } from '../../i18n'
import { toolsText } from '../../i18n/tools'
import { defineLesson, type Lesson, type LessonStepSpec } from '../../lessons/types'
import { createPlantSession, type PlantEvent } from '../../simulation/plantSession'
import type { SoilProfileId } from '../../simulation/SoilField'
import type { LimitingFactor } from '../../simulation/physiology'
import type { SpeciesId } from '../../simulation/species'
import { useModeStore } from '../../stores/modeStore'
import { usePlantViewStore } from '../../stores/plantViewStore'
import { newStroke, useSimStore } from '../../stores/simStore'
import type { WeatherState } from '../../simulation/weather'
import { useTimeStore } from '../../stores/timeStore'
import type { PlantLessonId } from './lessonList'
import { roomBeside } from './tools/spots'

const stores = { sim: useSimStore, time: useTimeStore, mode: useModeStore, view: usePlantViewStore }
type Stores = typeof stores

/** Nothing short: a sunflower's optimum, moist air and soil, a breeze. */
const GOOD: WeatherState = { temperature: 24, humidity: 0.7, light: 0.9, precipitation: 4, wind: 1 }
/** A drying spell. */
const DRY: WeatherState = { temperature: 32, humidity: 0.45, light: 0.95, precipitation: 0, wind: 6 }

/** A new bed of plants in hand-set weather, running at 1 day per second. `shared`: they share their soil and light. */
function freshBed(s: Stores, species: SpeciesId, soilProfile: SoilProfileId, weather: WeatherState, shared = false) {
  const origin = { species, soilProfile, weather: { ...weather }, ecosystem: shared }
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
  { text: t.liebig.dry, highlight: at('humidity'), setup: (s) => set(s, { wind: 1, humidity: 0.1 }), waitFor: (s) => limiting(s, 'stomatal'), timeoutDays: 1 },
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

/** The same rain as on a good day, under a sky that drinks. */
const AFTERNOON: Partial<WeatherState> = { temperature: 31, humidity: 0.15, light: 1, wind: 5 }

/** The focused leaf now: how open, and how full. */
const leaf = (s: Stores) => leafReading(s.sim.getState(), s.time.getState().speed)

const wilt = defineLesson(stores, {
  id: 'wilt',
  mode: 'plant',
  ...t.plantList.wilt,
  prepare: (s) => {
    freshBed(s, 'sunflower', 'loam', { ...GOOD, humidity: 0.75, precipitation: 6 })
    s.mode.getState().setScale('plant', 'leaf')
  },
  steps: [
    {
      text: t.wilt.open,
      highlight: at('stomata'),
      mark: (s) => s.sim.getState().age,
      waitFor: (s, mark) => s.sim.getState().age - mark >= 2 && leaf(s).stomata > 0.8,
      timeoutDays: 5,
    },
    {
      text: t.wilt.afternoon,
      highlight: at('humidity'),
      setup: (s) => set(s, AFTERNOON),
      waitFor: (s) => leaf(s).stomata < 0.5 && leaf(s).water < 0.8,
      timeoutDays: 2,
    },
    {
      text: t.wilt.roots,
      setup: (s) => s.mode.getState().setScale('plant', 'roots'),
      waitFor: (s) => s.mode.getState().scales.plant === 'roots',
      timeoutDays: 1,
    },
    { text: t.wilt.wet, highlight: at('supply') },
    {
      text: t.wilt.cost,
      highlight: at('rain'),
      setup: (s) => {
        s.mode.getState().setScale('plant', 'leaf')
        set(s, { precipitation: 14 })
      },
      // a day of heavy rain, and still the stomata
      mark: (s) => s.sim.getState().age,
      waitFor: (s, mark) => s.sim.getState().weather.precipitation >= 10 && s.sim.getState().age - mark >= 1 && limiting(s, 'stomatal'),
      timeoutDays: 3,
    },
    {
      text: t.wilt.relief,
      highlight: at('humidity'),
      setup: (s) => set(s, { temperature: 24, humidity: 0.75, wind: 1, precipitation: 6 }),
      waitFor: (s) => leaf(s).stomata > 0.8 && leaf(s).water > 0.9,
      timeoutDays: 2,
    },
    { text: t.wilt.end, highlight: at('stomata') },
  ],
})

/** Is there one of these among the inputs of the run? (A lesson begins with none; an undo takes them out again.) */
const did = (s: Stores, kind: PlantEvent['kind']) => times(s, kind) > 0
const times = (s: Stores, kind: PlantEvent['kind']) => s.sim.getState().journal.events.filter((e) => e.kind === kind).length
/** The plant being followed. */
const followed = (s: Stores) => {
  const { plot, focusId } = s.sim.getState()
  return plot.find((p) => p.id === focusId)!
}
const g = toolsText.lesson

const gardener = defineLesson(stores, {
  id: 'gardener',
  mode: 'plant',
  ...t.plantList.gardener,
  prepare: (s) => {
    freshBed(s, 'sunflower', 'loam', DRY, true)
    s.mode.getState().setScale('plant', 'garden')
    s.view.getState().setGardenOverlay('water')
    s.view.getState().setGardenCut(0)
    s.time.getState().setSpeed(3) // a month until they have drunk the block dry
  },
  steps: [
    { text: g.dry, highlight: at('supply'), waitFor: (s) => s.sim.getState().age > 1 && s.sim.getState().soil.supply < 0.9, timeoutDays: 45 },
    {
      text: g.water,
      highlight: at('tool-water'),
      inView: true,
      setup: (s) => {
        const { x, z } = followed(s)
        s.sim.getState().waterPatch(x, z, newStroke(), 8)
      },
      // (a single pour is not enough: the can has to be held)
      waitFor: (s) => did(s, 'water') && s.sim.getState().soil.supply >= 0.97,
      timeoutDays: 2,
    },
    {
      text: g.sow,
      highlight: at('tool-plant'),
      inView: true,
      setup: (s) => {
        const spot = roomBeside(s.sim.getState().plot, followed(s))
        if (spot) s.sim.getState().sowPlant('rose', spot.x, spot.z)
      },
      waitFor: (s) => did(s, 'sow'),
      timeoutDays: 1,
    },
    {
      text: g.fell,
      highlight: at('tool-fell'),
      inView: true,
      setup: (s) => {
        const { plot, focusId, removePlant } = s.sim.getState()
        const other = plot.find((p) => p.id !== focusId)
        if (other) removePlant(other.id)
      },
      waitFor: (s) => did(s, 'remove'),
      timeoutDays: 1,
    },
    {
      text: g.undo,
      highlight: at('tool-undo'),
      inView: true,
      setup: (s) => s.sim.getState().undo(),
      // (one plant back is enough, however many were felled)
      mark: (s) => times(s, 'remove'),
      waitFor: (s, felled) => times(s, 'remove') < felled || felled === 0,
      timeoutDays: 1,
    },
    { text: g.end },
  ],
})

export const PLANT_LESSONS: Record<PlantLessonId, Lesson> = { liebig, soilWater, rings, wilt, gardener }
