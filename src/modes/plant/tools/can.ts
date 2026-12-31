/** The watering can (pure): how many pours a hand that keeps holding it has made. */
import { POUR_STEPS } from '../../../simulation/ecosystem/gardening'

export interface Can {
  /** The action all its pours belong to (`newStroke`). */
  stroke: number
  /** The step of the last pour. */
  poured: number
}

/**
 * Pours owed at `step`, and the can after them. One every {@link POUR_STEPS} steps, however the steps
 * fall into frames: a paused clock pours nothing more, a fast one no more per day than a slow one.
 */
export function pourOn(can: Can, step: number): { can: Can; pours: number } {
  // (an undo with the can still held takes the clock back)
  if (step < can.poured) return { can: { ...can, poured: step }, pours: 0 }
  const pours = Math.floor((step - can.poured) / POUR_STEPS)
  return pours === 0 ? { can, pours } : { can: { ...can, poured: can.poured + pours * POUR_STEPS }, pours }
}
