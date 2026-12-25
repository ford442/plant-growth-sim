/** Which lessons plant mode has, for the sidebar. The lessons themselves are loaded on demand. */
import { m } from '../../i18n'
import type { LessonEntry } from '../../lessons/entry'

export type PlantLessonId = keyof typeof m.lessons.plantList

export const PLANT_LESSON_LIST: LessonEntry[] = (Object.keys(m.lessons.plantList) as PlantLessonId[]).map((id) => ({
  id,
  ...m.lessons.plantList[id],
  load: () => import('./lessons').then((module) => module.PLANT_LESSONS[id]),
}))
