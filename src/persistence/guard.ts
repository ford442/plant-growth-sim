/**
 * Narrow, hand-written runtime guards for snapshot sections (no dependency).
 *
 * A guard takes an `unknown` and either returns it as a `T` — rebuilt from the
 * fields the guard knows, so nothing else survives (no stray keys, no `__proto__`)
 * — or throws a {@link SnapshotError} naming the path that failed. {@link obj} is
 * typed against the interface it guards (`obj<SoilNodule>({ … })` must name every
 * field of `SoilNodule`, each with a guard of the right type), so a field added to a
 * state type is a compile error here until the schema learns it.
 *
 * Guards check *shape and range*. Cross-field rules (a focus id that is in the bed,
 * one face distance per face family) are each section's job, after its shape passed.
 */

/** A snapshot (or a part of one) that cannot be read. The message is shown to the user. */
export class SnapshotError extends Error {
  /**
   * The file is a *valid* save this build is too old to read, rather than a
   * damaged one. The difference matters at startup: a corrupt autosave is set
   * aside so a fresh session can start, but one from a newer build must be left
   * exactly where it is — the person has only to open the newer build again,
   * and discarding it would lose their plant and gem work as well.
   */
  readonly fromNewerVersion: boolean

  constructor(message: string, options: { fromNewerVersion?: boolean } = {}) {
    super(message)
    this.name = 'SnapshotError'
    this.fromNewerVersion = options.fromNewerVersion === true
  }
}

export type Guard<T> = (value: unknown, path: string) => T

const fail = (path: string, what: string): never => {
  throw new SnapshotError(`${path}: expected ${what}`)
}

/** A finite number (the codec's `-0` included; `NaN` and `±∞` are refused). */
export const num: Guard<number> = (v, p) => (typeof v === 'number' && Number.isFinite(v) ? v : fail(p, 'a finite number'))

/** A finite number in [lo, hi]. */
export const range =
  (lo: number, hi: number): Guard<number> =>
  (v, p) => {
    const n = num(v, p)
    return n >= lo && n <= hi ? n : fail(p, `a number in [${lo}, ${hi}]`)
  }

/** A whole number in [lo, hi]. */
export const int =
  (lo = Number.MIN_SAFE_INTEGER, hi = Number.MAX_SAFE_INTEGER): Guard<number> =>
  (v, p) => {
    const n = num(v, p)
    return Number.isInteger(n) && n >= lo && n <= hi ? n : fail(p, `a whole number in [${lo}, ${hi}]`)
  }

/** An unsigned 32-bit integer (PRNG states). */
export const u32: Guard<number> = int(0, 0xffffffff)
/** A signed 32-bit integer (PRNG states kept with `| 0`). */
export const i32: Guard<number> = int(-0x80000000, 0x7fffffff)

export const bool: Guard<boolean> = (v, p) => (typeof v === 'boolean' ? v : fail(p, 'true or false'))

export const str =
  (maxLength = 256): Guard<string> =>
  (v, p) =>
    typeof v === 'string' && v.length <= maxLength ? v : fail(p, `a string of at most ${maxLength} characters`)

/**
 * One of a string union. Takes a `Record<T, true>` rather than a list so a member
 * added to the union is a compile error until it is listed.
 */
export function oneOf<T extends string>(members: Record<T, true>): Guard<T> {
  const set = new Set<string>(Object.keys(members))
  const what = `one of ${[...set].join(', ')}`
  return (v, p) => (typeof v === 'string' && set.has(v) ? (v as T) : fail(p, what))
}

/** Exactly `value`. */
export const literal =
  <T extends string | number | boolean>(value: T): Guard<T> =>
  (v, p) =>
    v === value ? value : fail(p, JSON.stringify(value))

export const nullable =
  <T>(g: Guard<T>): Guard<T | null> =>
  (v, p) =>
    v === null ? null : g(v, p)

/** For an optional field: `undefined` (absent) or a `T`. */
export const optional =
  <T>(g: Guard<T>): Guard<T | undefined> =>
  (v, p) =>
    v === undefined ? undefined : g(v, p)

/** For a field that older saves do not have: `undefined` (absent) reads as `value`. */
export const defaulted =
  <T>(g: Guard<T>, value: T): Guard<T> =>
  (v, p) =>
    v === undefined ? value : g(v, p)

export function arr<T>(g: Guard<T>, maxLength: number): Guard<T[]> {
  return (v, p) => {
    if (!Array.isArray(v)) return fail(p, 'a list')
    if (v.length > maxLength) return fail(p, `a list of at most ${maxLength}`)
    return v.map((x, i) => g(x, `${p}[${i}]`))
  }
}

/** A list of exactly `length` (or a list whose length passes `length`). */
export function tuple<T>(g: Guard<T>, length: number): Guard<T[]> {
  return (v, p) => {
    if (!Array.isArray(v) || v.length !== length) return fail(p, `a list of ${length}`)
    return v.map((x, i) => g(x, `${p}[${i}]`))
  }
}

/** A `Float64Array` of exactly `length` finite values. */
export function f64(length: number): Guard<Float64Array> {
  return (v, p) => {
    if (!(v instanceof Float64Array) || v.length !== length) return fail(p, `${length} numbers`)
    for (let i = 0; i < v.length; i++) if (!Number.isFinite(v[i])) fail(`${p}[${i}]`, 'a finite number')
    return v
  }
}

/** A `Float32Array` of exactly `length` values in [lo, hi]. */
export function f32(length: number, lo: number, hi: number): Guard<Float32Array> {
  return (v, p) => {
    if (!(v instanceof Float32Array) || v.length !== length) return fail(p, `${length} numbers`)
    for (let i = 0; i < v.length; i++) if (!(v[i] >= lo && v[i] <= hi)) fail(`${p}[${i}]`, `a number in [${lo}, ${hi}]`)
    return v
  }
}

export type Shape<T> = { [K in keyof T]-?: Guard<T[K]> }

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !ArrayBuffer.isView(v)

/**
 * An object with exactly the fields of `shape` (an unknown field is refused, so a
 * file from a newer build fails loudly rather than half-loading). The result is a
 * new object holding only those fields.
 */
export function obj<T>(shape: Shape<T>): Guard<T> {
  const keys = Object.keys(shape) as (keyof T & string)[]
  const known = new Set<string>(keys)
  return (v, p) => {
    if (!isPlainObject(v)) return fail(p, 'an object')
    for (const k of Object.keys(v)) if (!known.has(k)) throw new SnapshotError(`${p}: unknown field "${k}"`)
    const out = {} as T
    for (const k of keys) {
      const value = shape[k](v[k], `${p}.${k}`)
      if (value !== undefined) out[k] = value
    }
    return out
  }
}

/** A record with exactly the keys of `members` (an enum-keyed table such as `Record<NicheId, number>`). */
export function recordOf<K extends string, V>(members: Record<K, true>, g: Guard<V>): Guard<Record<K, V>> {
  const shape = {} as Shape<Record<K, V>>
  for (const k of Object.keys(members) as K[]) shape[k] = g
  return obj(shape)
}

/** Either guard; the first that accepts wins (the second's error is the one reported). */
export const either =
  <A, B>(a: Guard<A>, b: Guard<B>): Guard<A | B> =>
  (v, p) => {
    try {
      return a(v, p)
    } catch {
      return b(v, p)
    }
  }

/** Run a guard and say whether it passed (for tests). */
export function accepts<T>(g: Guard<T>, v: unknown): boolean {
  try {
    g(v, '$')
    return true
  } catch (e) {
    if (e instanceof SnapshotError) return false
    throw e
  }
}
