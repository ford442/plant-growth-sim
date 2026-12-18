import type { Json } from './codec'

/**
 * One store's part of a snapshot. `capture` encodes the live state (`codec.encode`);
 * `prepare` validates a decoded section and hands back the function that applies it,
 * **without touching any store itself**, so a snapshot whose other sections fail is
 * refused whole and the running sim is left as it was.
 */
export interface SnapshotSection {
  capture(): Json
  /** Throws `SnapshotError` (with a readable message) when `raw` is not a state this build can run. */
  prepare(raw: unknown): () => void
}
