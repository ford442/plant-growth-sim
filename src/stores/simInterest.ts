/**
 * What the views on show need beyond the frame every view gets (`worker/frame.ts`): the stem
 * tissue for the cellular view, the shared soil for the garden view and its top layer for the ground. A view says so while it is
 * mounted; the sim worker then sends it. Without a worker the stores have everything anyway.
 */
import { useEffect } from 'react'
import type { EcosystemState } from '../simulation/ecosystem/ecosystem'
import { readGardenField, type GardenField, type GardenReading } from '../simulation/ecosystem/overlay'
import type { SoilProfileId } from '../simulation/SoilField'
import type { Wants } from '../worker/frame'

let tissueViews = 0
const overlays: GardenReading[] = []

export const currentWants = (): Wants => ({ tissue: tissueViews > 0, field: overlays.at(-1) ?? null })

/** Keep the focused plant's stem tissue up to date while this is mounted. */
export function useTissue(): void {
  useEffect(() => {
    tissueViews++
    return () => void tissueViews--
  }, [])
}

/** Keep {@link gardenField} up to date with `overlay` while this is mounted. */
export function useGardenField(overlay: GardenReading): void {
  useEffect(() => {
    overlays.push(overlay)
    return () => void overlays.splice(overlays.indexOf(overlay), 1)
  }, [overlay])
}

let received: GardenField | null = null
export function receiveGardenField(field: GardenField | null): void {
  received = field
}

/**
 * The shared soil as the garden view draws it: what the worker last sent, or read from the state
 * itself when there is no worker. The same object while nothing has changed.
 */
export function gardenField(eco: EcosystemState, profile: SoilProfileId, overlay: GardenReading): GardenField | null {
  if (eco.fields.water.length === 0 || mirrored) return received?.overlay === overlay ? received : null
  if (!own || own.field.overlay !== overlay || own.of !== eco.fields || own.field.settled !== eco.settled) {
    own = { of: eco.fields, field: readGardenField(eco, profile, overlay) }
  }
  return own.field
}
let own: { of: EcosystemState['fields']; field: GardenField } | null = null

/** Is the state on the page only the worker's mirror (whose soil volume lags)? */
let mirrored = false
export function setMirrored(on: boolean): void {
  mirrored = on
  received = null
}
