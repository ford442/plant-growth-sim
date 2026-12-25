import { beforeEach, describe, expect, it } from 'vitest'
import { BROKEN_KEY, STORAGE_KEY, restoreSaved } from './session'
import { SNAPSHOT_VERSION } from './migrations'
import { serializeSnapshot, toSnapshot } from './snapshot'
import { useSimStore } from '../stores/simStore'
import { useToastStore } from '../stores/toastStore'

/**
 * What startup does with an autosave it cannot read.
 *
 * The two cases are not the same and must not be treated the same. A damaged
 * file is set aside so the app can start; a file from a **newer build** is
 * intact and will be readable again the moment that build is opened, so it has
 * to be left alone. Getting this wrong loses the plant and gem work in the save
 * as well, with no way back — the autosave is one file for all three modes.
 */

/** A `Storage` that lives in memory, so the test owns every key. */
function fakeStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, v),
  }
}

beforeEach(() => {
  useSimStore.getState().reset()
  useToastStore.setState({ toasts: [] })
})

describe('restoring an autosave that cannot be read', () => {
  it('restores a good save', () => {
    const store = fakeStorage()
    store.setItem(STORAGE_KEY, serializeSnapshot(toSnapshot()))
    expect(restoreSaved(store)).toBe(true)
    expect(store.getItem(BROKEN_KEY)).toBeNull()
    expect(store.getItem(STORAGE_KEY)).not.toBeNull()
  })

  it('sets a damaged save aside and starts fresh', () => {
    const store = fakeStorage()
    store.setItem(STORAGE_KEY, '{"format":"plantlab","version":1,"sections":{"plant":"nonsense"}}')
    expect(restoreSaved(store)).toBe(false)
    expect(store.getItem(BROKEN_KEY)).not.toBeNull()
    expect(store.getItem(STORAGE_KEY)).toBeNull()
  })

  it('leaves a save from a newer build exactly where it is', () => {
    const store = fakeStorage()
    const file = JSON.parse(serializeSnapshot(toSnapshot())) as Record<string, unknown>
    file['version'] = SNAPSHOT_VERSION + 1
    const text = JSON.stringify(file)
    store.setItem(STORAGE_KEY, text)

    expect(restoreSaved(store)).toBe(false)
    // untouched, and not copied into the broken slot either
    expect(store.getItem(STORAGE_KEY)).toBe(text)
    expect(store.getItem(BROKEN_KEY)).toBeNull()
    // and the person is told why, in terms of the version rather than damage
    const said = useToastStore.getState().toasts.map((t) => t.text).join(' ')
    expect(said).toMatch(/newer version/i)
    expect(said).not.toMatch(/could not be restored/i)
  })
})
