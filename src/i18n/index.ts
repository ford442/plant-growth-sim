/**
 * The first-load message catalogue (shell and plant mode). Gem and parasite mode have their own
 * (`gem.ts` over `en.gem.ts`, `parasite.ts` over `en.parasite.ts`), imported only from their chunks.
 */
import { en } from './en'
import { pick } from './locale'

/** The type every locale's catalogue has to satisfy. */
export type Messages = typeof en

export const m: Messages = pick({ en })
