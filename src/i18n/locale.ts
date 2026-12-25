/**
 * Which language the page is in, and how a catalogue is picked for it.
 *
 * To add a locale: put its id in `LOCALE_IDS`. Every `pick(...)` call is then a compile error until
 * it has a table for the new id, typed against the English one, so a missing key cannot ship (the
 * same idea as the `Record<SpeciesId, …>` tables).
 */
export const LOCALE_IDS = ['en'] as const
export type Locale = (typeof LOCALE_IDS)[number]

const isLocale = (id: string): id is Locale => (LOCALE_IDS as readonly string[]).includes(id)

/** `?lang=` first, then the browser's preference, then English. */
export function chooseLocale(search: string, preferred: readonly string[]): Locale {
  const asked = new URLSearchParams(search).get('lang')
  for (const tag of asked ? [asked, ...preferred] : preferred) {
    const id = tag.toLowerCase().split('-')[0]
    if (isLocale(id)) return id
  }
  return 'en'
}

/** Fixed for the life of the page: changing language is a reload. */
export const locale: Locale = chooseLocale(
  typeof window === 'undefined' ? '' : window.location.search,
  typeof navigator === 'undefined' ? [] : (navigator.languages ?? []),
)

/** The table for the page's language. Every locale needs one. */
export function pick<T>(tables: Record<Locale, T>): T {
  return tables[locale]
}
