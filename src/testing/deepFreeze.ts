/**
 * Purity helpers for tests: prove a pure step neither mutates nor aliases its input.
 *
 * `Object.freeze` throws on a typed array that has elements, so the soil's
 * `Float64Array` fields cannot be frozen. `deepFreeze` therefore freezes every
 * plain object and array it reaches, and for each typed array it records a copy;
 * `expectNotMutated` later compares the live arrays with those copies.
 *
 * Test-only (nothing in `src` imports it).
 */
import { expect } from 'vitest'

const copies = new WeakMap<ArrayBufferView, Uint8Array>()

const bytesOf = (v: ArrayBufferView) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength)

export function deepFreeze<T>(o: T): T {
  if (!o || typeof o !== 'object') return o
  if (ArrayBuffer.isView(o)) {
    if (!copies.has(o)) copies.set(o, bytesOf(o).slice())
    return o
  }
  if (!Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o)) deepFreeze(v)
  }
  return o
}

/** Every typed array `deepFreeze` saw under `o` still holds the bytes it had then. */
export function expectNotMutated(o: unknown, seen = new Set<unknown>()): void {
  if (!o || typeof o !== 'object' || seen.has(o)) return
  seen.add(o)
  if (ArrayBuffer.isView(o)) {
    const before = copies.get(o)
    if (before) {
      const now = bytesOf(o)
      expect(now.length).toBe(before.length)
      let firstDifference = -1
      for (let i = 0; i < now.length && firstDifference < 0; i++) if (now[i] !== before[i]) firstDifference = i
      expect(firstDifference, 'first mutated byte of a typed array that was frozen as a copy').toBe(-1)
    }
    return
  }
  for (const v of Object.values(o)) expectNotMutated(v, seen)
}
