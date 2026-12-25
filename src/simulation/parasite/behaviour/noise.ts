/**
 * Counter-based deterministic noise for the arena.
 *
 * The rest of the parasite simulation draws from one `Rng` in a fixed order, so
 * *when* a draw happens is part of the result. That is right for events (a
 * capture roll, a lifespan) but wrong for a rodent's wander: a rodent's path
 * must not change because another rodent was born earlier in the list, or the
 * arena would reshuffle every time the population moved.
 *
 * So wander is a pure function of `(seed, stream, n)` — the same counter-based
 * hashing the ecosystem uses (`ecosystem`'s `chance`), kept here so the parasite
 * simulation stays self-contained. No state advances, nothing to fork, and the
 * same rodent at the same settle step always steers the same way.
 */

/** A 0–1 value from three integers. Deterministic, no state. */
export function hash01(seed: number, stream: number, n: number): number {
  let h = (seed ^ Math.imul(stream + 0x9e3779b9, 0x85ebca6b)) >>> 0
  h = (h ^ Math.imul(n + 0x165667b1, 0xc2b2ae35)) >>> 0
  h = Math.imul(h ^ (h >>> 15), h | 1) >>> 0
  h ^= h + Math.imul(h ^ (h >>> 7), h | 61)
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296
}

/** The same value mapped onto [-1, 1]. */
export const hashSigned = (seed: number, stream: number, n: number): number => hash01(seed, stream, n) * 2 - 1
