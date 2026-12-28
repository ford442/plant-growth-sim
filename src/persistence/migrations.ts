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

/**
 * The v2 default for `config.tuning.attractionDays`. Spelled out here rather
 * than imported from `simulation/parasite/tuning.ts` on purpose: a migration has
 * to keep filling the value that version expected, even if the live default
 * moves later.
 */
const DEFAULT_ATTRACTION_DAYS = 60

/**
 * The v3 aperture for plants saved without one: half open, as a new seedling's
 * (`STOMATA_START` when v3 was written). Within simulated hours it is wherever the
 * weather puts it, so the guess leaves no trace.
 */
const DEFAULT_STOMATA = 0.5

/**
 * The v4 tally of the day in progress, for a session saved without one: it starts at the load, so
 * that day's record covers what is left of it. (`NEW_DAY` when v4 was written.)
 */
const DEFAULT_TODAY = {
  steps: 0,
  weather: { temperature: 0, humidity: 0, light: 0, precipitation: 0, wind: 0 },
  plantSteps: 0,
  growth: 0,
  brightest: -1,
  limiting: 'none',
}

export const SNAPSHOT_VERSION = 5

export type SnapshotJson = { [key: string]: Json }
/** Upgrade a file of version v to version v + 1 (pure; it may return the input changed or a new object). */
export type Migration = (file: SnapshotJson) => SnapshotJson

const isRecord = (v: Json | undefined): v is SnapshotJson => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * v1 → v2: the behavioural layer (issue #76) added four required fields to the
 * parasite section — `world.behaviour`, `config.behaviour`,
 * `config.tuning.attractionDays` and `campaign`. A v1 file has none of them, and
 * the section's guards require all four, so this fills their defaults: the layer
 * off, no arena, the stock deadline, and a campaign at its first stage.
 *
 * `attractionDays` is the easy one to forget, because it is nested inside a
 * tuning object that otherwise reads fine. `snapshot.test.ts` builds a real v1
 * file by deleting all four and asserts each default comes back.
 *
 * Nothing else moved: a v1 plant or gem section is read unchanged.
 */
const parasiteBehaviour: Migration = (file) => {
  const sections = file['sections']
  if (!sections || typeof sections !== 'object' || Array.isArray(sections)) return file
  const parasite = (sections as { [key: string]: Json })['parasite']
  if (!parasite || typeof parasite !== 'object' || Array.isArray(parasite)) return file

  const part = parasite as { [key: string]: Json }
  const world = part['world']
  const config = part['config']
  // the tuning object gains a field too, so it is rebuilt rather than carried
  const tuning =
    config && typeof config === 'object' && !Array.isArray(config)
      ? (config as { [key: string]: Json })['tuning']
      : undefined
  const migratedConfig =
    config && typeof config === 'object' && !Array.isArray(config)
      ? {
          ...(config as { [key: string]: Json }),
          behaviour: false,
          ...(tuning && typeof tuning === 'object' && !Array.isArray(tuning)
            ? { tuning: { attractionDays: DEFAULT_ATTRACTION_DAYS, ...(tuning as { [key: string]: Json }) } }
            : {}),
        }
      : undefined
  return {
    ...file,
    sections: {
      ...(sections as { [key: string]: Json }),
      parasite: {
        ...part,
        ...(world && typeof world === 'object' && !Array.isArray(world)
          ? { world: { ...(world as { [key: string]: Json }), behaviour: null } }
          : {}),
        ...(migratedConfig ? { config: migratedConfig } : {}),
        campaign: { stage: 0, cleared: [] },
      },
    },
  }
}

/** v2 → v3: every plant carries how far its stomata are open (`stomata`), the focused one's copy included. */
const stomata: Migration = (file) => {
  const sections = file['sections']
  if (!isRecord(sections)) return file
  const plant = sections['plant']
  if (!isRecord(plant)) return file
  const plot = plant['plot']
  return {
    ...file,
    sections: {
      ...sections,
      plant: {
        ...plant,
        stomata: DEFAULT_STOMATA,
        ...(Array.isArray(plot) ? { plot: plot.map((p) => (isRecord(p) ? { ...p, stomata: DEFAULT_STOMATA } : p)) } : {}),
      },
    },
  }
}

/**
 * v3 → v4: a day in the history says how it went (`growth`, `limiting`, and `weather` as the day's
 * mean) and the session tallies the day in progress (`today`). What v3 kept as a day's weather was
 * a reading at the midnight that ended it, dark in every record, so it is dropped rather than
 * passed off as the day's.
 */
const dayMeans: Migration = (file) => {
  const sections = file['sections']
  if (!isRecord(sections)) return file
  const plant = sections['plant']
  if (!isRecord(plant)) return file
  const history = plant['history']
  return {
    ...file,
    sections: {
      ...sections,
      plant: {
        ...plant,
        today: DEFAULT_TODAY,
        ...(Array.isArray(history) ? { history: history.map((h) => (isRecord(h) ? { ...h, weather: null, growth: null, limiting: null } : h)) } : {}),
      },
    },
  }
}

/** v4 → v5: a day in the history also keeps the plant's biomass and nutrition. Nothing in a v4 file says what they were. */
const dayStanding: Migration = (file) => {
  const sections = file['sections']
  if (!isRecord(sections)) return file
  const plant = sections['plant']
  if (!isRecord(plant)) return file
  const history = plant['history']
  if (!Array.isArray(history)) return file
  return {
    ...file,
    sections: {
      ...sections,
      plant: { ...plant, history: history.map((h) => (isRecord(h) ? { ...h, biomass: null, nutrientStatus: null } : h)) },
    },
  }
}

/** `MIGRATIONS[v]` upgrades a v file to v + 1. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = { 1: parasiteBehaviour, 2: stomata, 3: dayMeans, 4: dayStanding }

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
      { fromNewerVersion: true },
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
