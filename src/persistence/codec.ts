/**
 * Store state ⇄ plain JSON, exactly.
 *
 * Store state is almost JSON already. Two things are not: the soil's typed arrays
 * (`Float64Array` slices, the `Float32Array` volume), and the numbers JSON cannot spell (`-0`, `NaN`, `±Infinity` — `JSON.stringify`
 * writes `-0` as `0` and the rest as `null`). {@link encode} tags both:
 *
 *   Float64Array → { "$f64": "<base64 of its bytes>" }   (bit for bit, little-endian)
 *   Float32Array → { "$f32": "<…>" }
 *   -0, NaN, ±∞  → { "$num": "-0" | "NaN" | "Infinity" | "-Infinity" }
 *
 * and {@link decode} turns the tags back. Every other number is written as JSON writes
 * it (the shortest decimal that reads back to the same double), so
 * `decode(JSON.parse(JSON.stringify(encode(x))))` is bit-identical to `x`.
 *
 * `decode` checks only the tags; whether the result is a valid state is the schema's
 * job (`guard.ts` and the sections), which runs on what `decode` returns.
 */
import { SnapshotError } from './guard'

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

const F64 = '$f64'
const F32 = '$f32'
const NUM = '$num'

// ---------------------------------------------------------------------------
// base64 / base64url of bytes (btoa / atob exist in browsers and in node ≥ 16)
// ---------------------------------------------------------------------------

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const CHUNK = 0x8000 // String.fromCharCode's argument list has a limit
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary)
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

export function base64ToBytes(text: string): Uint8Array {
  if (!BASE64.test(text) || text.length % 4 !== 0) throw new SnapshotError('not valid base64')
  const binary = atob(text)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

/** URL-safe base64 without padding (RFC 4648 §5), for `?s=`. */
export const bytesToBase64Url = (bytes: Uint8Array): string =>
  bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export function base64UrlToBytes(text: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new SnapshotError('the link is not valid base64url')
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
  return base64ToBytes(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
}

// ---------------------------------------------------------------------------
// encode / decode
// ---------------------------------------------------------------------------

function encodeNumber(n: number): Json {
  if (Number.isNaN(n)) return { [NUM]: 'NaN' }
  if (n === Infinity) return { [NUM]: 'Infinity' }
  if (n === -Infinity) return { [NUM]: '-Infinity' }
  if (n === 0 && 1 / n < 0) return { [NUM]: '-0' }
  return n
}

/** State → JSON-safe value. Throws on anything a store should not hold (functions, Maps, other typed arrays). */
export function encode(value: unknown): Json {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value
  if (typeof value === 'number') return encodeNumber(value)
  if (value instanceof Float64Array) {
    return { [F64]: bytesToBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) }
  }
  if (value instanceof Float32Array) {
    return { [F32]: bytesToBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) }
  }
  if (Array.isArray(value)) return value.map(encode)
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: { [key: string]: Json } = {}
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue // an absent optional field
      if (k.startsWith('$')) throw new Error(`cannot encode key "${k}": "$" keys are reserved for tags`)
      out[k] = encode(v)
    }
    return out
  }
  throw new Error(`cannot encode a ${Object.prototype.toString.call(value)} in a snapshot`)
}

const SPECIAL: Record<string, number> = { NaN: NaN, Infinity: Infinity, '-Infinity': -Infinity, '-0': -0 }

/** Largest typed arrays a snapshot may carry, in elements (a slice's field is 384, the shared soil's 131 072). */
const MAX_F64 = 1 << 16
const MAX_F32 = 1 << 17

/** JSON → state-shaped value (tags undone). Throws {@link SnapshotError} on a malformed tag. */
export function decode(json: unknown, path = '$'): unknown {
  if (json === null || typeof json === 'boolean' || typeof json === 'string' || typeof json === 'number') return json
  if (Array.isArray(json)) return json.map((v, i) => decode(v, `${path}[${i}]`))
  if (typeof json !== 'object') throw new SnapshotError(`${path}: unexpected ${typeof json}`)
  const obj = json as Record<string, unknown>
  const keys = Object.keys(obj)
  if (keys.length === 1 && (keys[0] === F64 || keys[0] === F32)) {
    const [tag] = keys
    const [size, most, name] = tag === F64 ? [8, MAX_F64, 'Float64Array'] : [4, MAX_F32, 'Float32Array']
    const text = obj[tag]
    if (typeof text !== 'string') throw new SnapshotError(`${path}: ${tag} must be a string`)
    if (text.length > most * size * 1.4 + 8) throw new SnapshotError(`${path}: bad ${name} length`)
    const { buffer, byteLength } = base64ToBytes(text)
    if (byteLength % size !== 0 || byteLength / size > most) throw new SnapshotError(`${path}: bad ${name} length`)
    return tag === F64 ? new Float64Array(buffer) : new Float32Array(buffer)
  }
  if (keys.length === 1 && keys[0] === NUM) {
    const text = obj[NUM]
    if (typeof text !== 'string' || !(text in SPECIAL)) throw new SnapshotError(`${path}: bad $num`)
    return SPECIAL[text]
  }
  // a plain object with only own data (JSON.parse never builds anything else, but a caller might)
  const out: Record<string, unknown> = {}
  for (const k of keys) {
    if (k.startsWith('$')) throw new SnapshotError(`${path}: unknown tag "${k}"`)
    Object.defineProperty(out, k, { value: decode(obj[k], `${path}.${k}`), enumerable: true, writable: true, configurable: true })
  }
  return out
}
