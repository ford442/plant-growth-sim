import { gemEn } from './en.gem'
import { pick } from './locale'

export const gm: typeof gemEn = pick({ en: gemEn })
