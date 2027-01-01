/**
 * Every lesson can be finished. Each one is prepared and then, step by step, "done for you" and
 * run on the shared clock at the speed the lesson sets; its `waitFor` has to come true within
 * the step's `timeoutDays`. A retune that breaks a lesson fails here.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { PLANT_LESSONS } from '../modes/plant/lessons'
import { PLANT_LESSON_LIST } from '../modes/plant/lessonList'
import { GEM_LESSON_LIST } from '../modes/gem/lessons'
import { PARASITE_LESSON_LIST } from '../modes/parasite/lessons'
import { tickParasiteMode } from '../modes/parasite/runtime'
import { tickSimulations } from '../stores/clockDriver'
import { useLessonStore } from '../stores/lessonStore'
import { useLyticStore } from '../stores/lyticStore'
import { useModeStore } from '../stores/modeStore'
import { useSimStore } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import { MODES } from '../modes/registry'
import type { Lesson } from './types'

const FRAME = 0.1 // the longest frame the clocks accept, seconds

const all = [...PLANT_LESSON_LIST, ...GEM_LESSON_LIST, ...PARASITE_LESSON_LIST]

/** Run the clock as the page would until `waitFor` is true, or `days` simulated days have passed at the speed that is set. */
function run(lesson: Lesson, days: number): number | null {
  const perFrame = FRAME * useTimeStore.getState().speed
  for (let frame = 0; frame <= Math.ceil(days / perFrame); frame++) {
    useLessonStore.getState().poll()
    if (useLessonStore.getState().done) return frame * perFrame
    if (useTimeStore.getState().isPlaying) tickSimulations(FRAME)
    if (lesson.mode === 'parasite') useLyticStore.getState().setActive(useModeStore.getState().scales.parasite === 'sandbox')
  }
  return null
}

beforeEach(() => {
  useLessonStore.getState().exit()
  useLyticStore.getState().setActive(false)
})

describe('the lessons', () => {
  it('are the seven of the plan and the gardener’s, with unique ids', () => {
    expect(all.map((l) => l.id)).toEqual(['liebig', 'soilWater', 'rings', 'wilt', 'gardener', 'inclusions', 'latency', 'lytic'])
    expect(tickParasiteMode).toBeTypeOf('function') // importing it registers the parasite ticker
  })

  it.each(all.map((l) => [l.id, l] as const))('%s: every step is reachable', async (_id, entry) => {
    const lesson = await entry.load()
    useLessonStore.getState().start(lesson)
    for (let i = 0; i < lesson.steps.length; i++) {
      const step = lesson.steps[i]
      expect(step.text.trim(), `step ${i + 1}`).not.toBe('')
      useLessonStore.getState().go(i)
      if (step.setup) useLessonStore.getState().doIt()
      if (!step.waitFor) continue
      expect(step.timeoutDays, `step ${i + 1} needs a timeout`).toBeGreaterThan(0)
      const took = run(lesson, step.timeoutDays!)
      expect(took, `step ${i + 1} (“${step.text.slice(0, 60)}…”) within ${step.timeoutDays} days`).not.toBeNull()
    }
  }, 60_000)

  it('make the visitor act: no plant step with a setup is already done before it', () => {
    const lesson = PLANT_LESSONS.liebig
    useLessonStore.getState().start(lesson)
    run(lesson, lesson.steps[0].timeoutDays!)
    // from the second step on, each factor is new
    for (let i = 1; i < lesson.steps.length - 1; i++) {
      useLessonStore.getState().go(i)
      useLessonStore.getState().poll()
      expect(useLessonStore.getState().done, `step ${i + 1}`).toBe(false)
      useLessonStore.getState().doIt()
      expect(run(lesson, lesson.steps[i].timeoutDays!), `step ${i + 1}`).not.toBeNull()
    }
  })

  it('takes one plant brought back for an undo, however many were felled', () => {
    const lesson = PLANT_LESSONS.gardener
    useLessonStore.getState().start(lesson)
    const { plot, removePlant, undo } = useSimStore.getState()
    for (const p of plot.slice(1, 3)) removePlant(p.id)
    const step = lesson.steps.findIndex((s) => s.highlight?.includes('tool-undo'))
    const done = () => {
      useLessonStore.getState().poll()
      return useLessonStore.getState().done
    }
    useLessonStore.getState().go(step)
    expect(done()).toBe(false)
    useLessonStore.getState().doIt()
    expect(done()).toBe(true)
    expect(useSimStore.getState().plot).toHaveLength(plot.length - 1)
    undo()
    expect(useSimStore.getState().plot).toHaveLength(plot.length)
  })

  it('only name scales their mode has', async () => {
    for (const entry of all) {
      const lesson = await entry.load()
      useLessonStore.getState().start(lesson)
      for (let i = 0; i < lesson.steps.length; i++) {
        useLessonStore.getState().go(i)
        useLessonStore.getState().doIt()
        const scale = useModeStore.getState().scales[lesson.mode]
        expect(MODES[lesson.mode].tabs.map((t) => t.id)).toContain(scale)
      }
    }
  })
})
