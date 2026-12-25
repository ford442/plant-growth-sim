/**
 * Colours and ramps for the Field view.
 *
 * Same register as the rest of parasite mode: dark ground, and the things that
 * carry meaning are the bright ones. The one colour that *encodes* something is
 * the rodent's, which runs from the teal of an intact aversion to the violet of
 * an animal that has lost it — the same violet the bradyzoites and cyst walls
 * use, so "violet means the parasite has done something here" holds across every
 * view in the mode.
 */

import { ATTRACTION_FLOOR } from '../../../simulation/parasite/behaviour/manipulation'

export const FIELD_PALETTE = {
  /** Bare ground. Dark, but not the background: the arena's extent must read. */
  ground: '#121a20',
  /** The arena's boundary. */
  edge: '#3c5a68',
  /** A rodent with its aversion intact. */
  alert: '#5eead4',
  /** A rodent that has lost it. */
  manipulated: '#a78bfa',
  /** A rodent actively drawn toward cat odour. */
  attracted: '#f472b6',
  /** The focal rodent's marker ring. */
  focal: '#fbbf24',
  /** Cats. */
  felid: '#f0a868',
  /** A cat that has locked on to something. */
  hunting: '#fb7185',
  /** A rodent sheltering in its burrow. */
  sheltering: '#2a4a52',
  burrow: '#16202a',
} as const

/**
 * Cat odour as a colour, 0–1 after normalising. Dark ground → deep red → amber:
 * a heat ramp, so "how dangerous is this ground" reads without a legend. Kept
 * pure and separate from the texture writer so `palette.test.ts` can hold the
 * line that the ramp never brightens the ground past the agents on it.
 */
export function odourRamp(t: number, out: [number, number, number]): [number, number, number] {
  const x = t < 0 ? 0 : t > 1 ? 1 : t
  // ease in, so a faint trail is visible without the strong ground washing out
  const e = Math.sqrt(x)
  out[0] = 0.05 + 0.72 * e
  out[1] = 0.06 + 0.3 * e * e
  out[2] = 0.09 + 0.08 * e * e
  return out
}

/**
 * Rodent body colour from its aversion multiplier. 1 → alert teal, 0 → violet,
 * below 0 → the pink of active attraction. Returned as a hex string the caller
 * feeds to `THREE.Color`; the three stops are the ones `fearLabel` names.
 */
export function rodentColor(fearGain: number): string {
  if (fearGain <= -0.05) return FIELD_PALETTE.attracted
  if (fearGain <= 0.15) return FIELD_PALETTE.manipulated
  return FIELD_PALETTE.alert
}

/** Odour concentration the heat ramp saturates at. The field is capped at 4. */
export const ODOUR_FULL_SCALE = 2.5

/**
 * How much larger than life the animals are drawn, as a multiple.
 *
 * A 20 cm rodent on a 40 m field is two thousandths of the view: honest, and
 * invisible. The arena is a **map**, so its agents are drawn as map symbols at a
 * readable size, the way the bed view magnifies seedlings (`bedMagnification`).
 * The scale bar in the overlay measures the *ground*, which is to scale, and the
 * sidebar says the animals are not.
 */
export const DRAW_SCALE = 5

/** Drawn body length, metres (before `DRAW_SCALE`). */
export const RODENT_BODY_M = 0.18
export const FELID_BODY_M = 0.52

/** Aversion at which the attraction end of the colour ramp is reached. */
export const ATTRACTION_FULL = -ATTRACTION_FLOOR
