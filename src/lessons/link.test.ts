import { beforeEach, describe, expect, it } from 'vitest'
import { GEM_LESSON_LIST } from '../modes/gem/lessons'
import { PARASITE_LESSON_LIST } from '../modes/parasite/lessons'
import { PLANT_LESSON_LIST } from '../modes/plant/lessonList'
import { useModeStore } from '../stores/modeStore'
import { useToastStore } from '../stores/toastStore'
import { LESSON_MODES, openLessonLink, takeLinkedLesson } from './link'

const LISTS = { plant: PLANT_LESSON_LIST, gem: GEM_LESSON_LIST, parasite: PARASITE_LESSON_LIST }

beforeEach(() => {
  useModeStore.getState().setMode('plant')
  useToastStore.setState({ toasts: [] })
})

describe('lesson links', () => {
  it('know every lesson, in the mode that lists it', () => {
    const listed = Object.entries(LISTS).flatMap(([mode, list]) => list.map((l) => [l.id, mode]))
    expect(Object.entries(LESSON_MODES).sort()).toEqual(listed.sort())
  })

  it('switch to the lesson’s mode, and hand it to that mode’s list once', () => {
    openLessonLink('latency')
    expect(useModeStore.getState().mode).toBe('parasite')
    expect(takeLinkedLesson(PLANT_LESSON_LIST)).toBeNull()
    expect(takeLinkedLesson(PARASITE_LESSON_LIST)?.id).toBe('latency')
    expect(takeLinkedLesson(PARASITE_LESSON_LIST)).toBeNull()
  })

  it('say so when there is no such lesson, and change nothing', () => {
    for (const id of ['', 'nope', 'toString']) openLessonLink(id)
    expect(useModeStore.getState().mode).toBe('plant')
    expect(useToastStore.getState().toasts.map((t) => t.kind)).toContain('error')
    expect(takeLinkedLesson([...PLANT_LESSON_LIST, ...GEM_LESSON_LIST, ...PARASITE_LESSON_LIST])).toBeNull()
  })
})
