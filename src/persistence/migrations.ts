/**
 * Snapshot schema versions.
 *
 * {@link SNAPSHOT_VERSION} is the version this build writes. A file of an older
 * version is upgraded one step at a time: `MIGRATIONS[v]` takes a v file (its JSON,
 * before any tag is decoded) and returns a v + 1 file, so a v1 file goes through
 * every migration up to the current one. A file of a *newer* version is refused with
 * a readable message: it may hold state this build does not know how to run.
 *
 * Adding a version: bump `SNAPSHOT_VERSION`, add `MIGRATIONS[old]`, and keep a saved
 * old file (or a builder for one) in the tests (`snapshot.test.ts` shows the pattern
 * with a v2 written in the test suite).
 */
import type { Json } from './codec'
import { SnapshotError } from './guard'

export const SNAPSHOT_VERSION = 1

export type SnapshotJson = { [key: string]: Json }
/** Upgrade a file of version v to version v + 1 (pure; it may return the input changed or a new object). */
export type Migration = (file: SnapshotJson) => SnapshotJson

/** `MIGRATIONS[v]` upgrades a v file to v + 1. Empty while there is only v1. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {}

export interface VersionPolicy {
  /** The version this build reads natively. */
  current: number
  migrations: Readonly<Record<number, Migration>>
}

export const DEFAULT_POLICY: VersionPolicy = { current: SNAPSHOT_VERSION, migrations: MIGRATIONS }

/** Bring `file` up to `policy.current`; throws {@link SnapshotError} for a future or unreadable version. */
export function migrate(file: SnapshotJson, policy: VersionPolicy = DEFAULT_POLICY): SnapshotJson {
  const version = file['version']
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new SnapshotError('the file has no readable version number')
  }
  if (version > policy.current) {
    throw new SnapshotError(
      `this save was made by a newer version of the app (format v${version}); this one reads up to v${policy.current}. Reload to update, then try again.`,
    )
  }
  let out = file
  for (let v = version; v < policy.current; v++) {
    const step = policy.migrations[v]
    if (!step) throw new SnapshotError(`no upgrade from format v${v} to v${v + 1}`)
    out = step(out)
    if (out['version'] !== v + 1) out = { ...out, version: v + 1 }
  }
  return out
}
