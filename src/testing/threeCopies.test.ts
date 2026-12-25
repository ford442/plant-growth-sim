/**
 * The test run holds one copy of three.
 *
 * A second copy (drei or fiber loading their CommonJS builds, which `require('three')`) is harmless
 * until something compares an `instanceof` or a shared constant across the two, and then it is a
 * confusing failure. three's ES build announces every copy that is evaluated by writing
 * `window.__THREE__`, so this counts the announcements while loading everything in the app that pulls
 * three in. Its CommonJS build announces nothing, so node's `require` cache is checked too.
 *
 * Keep this the only thing in its file: it needs a worker in which three is not loaded yet.
 */
import { afterAll, expect, it } from 'vitest'

const announced: string[] = []

/** The files node has loaded with `require` in this worker. Typed by hand: there is no @types/node. */
function requiredByNode(): string[] {
  const { process } = globalThis as unknown as {
    process: { getBuiltinModule(id: 'module'): { createRequire(from: string): { cache: object } } }
  }
  return Object.keys(process.getBuiltinModule('module').createRequire(import.meta.url).cache)
}

Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    // the few things the app and its dependencies read at import time wherever there is a window
    navigator: globalThis.navigator,
    location: { search: '' },
    // always reads as unset, so a second copy writes too (instead of only warning)
    get __THREE__(): string | undefined {
      return undefined
    },
    set __THREE__(revision: string) {
      announced.push(revision)
    },
  },
})

afterAll(() => {
  Reflect.deleteProperty(globalThis, 'window')
})

it('loads three exactly once: the core, R3F, drei and both lazy modes', async () => {
  await import('three')
  await import('@react-three/fiber')
  await import('@react-three/drei')
  await import('../modes/gem/GemMode')
  await import('../modes/parasite/ParasiteMode')
  await import('../rendering/instancing/useHideWhileEmpty')
  expect(announced).toHaveLength(1)
  expect(requiredByNode().filter((file) => /node_modules[\\/]three[\\/]/.test(file))).toEqual([])
}, 60_000)
