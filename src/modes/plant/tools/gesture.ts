/**
 * What a pointer pressed on the view means (pure): the camera is turned by the same finger that
 * plants and cuts, so a press acts only if it stayed where it went down. How far it strayed counts,
 * not where it ended: a drag that comes back is still a drag.
 */

/** Pixels a press may wander and still be a click: a hand on a mouse, a thumb on glass. */
export const SLOP = { mouse: 4, touch: 12 } as const
/** Milliseconds a press must keep still to be a hold: a can that pours, and a preview under a finger. */
export const HOLD_MS = { pour: 180, preview: 400 } as const

/** `still`: could yet be a click. `drag`: it turns the camera. `held`: it kept still long enough, and now moves the tool. */
export type Press = 'still' | 'drag' | 'held'

export class Gesture {
  private down: { id: number; x: number; y: number; slop: number } | null = null
  private press: Press = 'still'
  private others = new Set<number>()

  /** The press under way, or null. */
  get state(): Press | null {
    return this.down && this.press
  }

  /** The pointer that makes it. */
  get pointer(): number | null {
    return this.down?.id ?? null
  }

  /** A pointer goes down. True if it begins a press; a second finger instead makes the first a drag (a pinch). */
  start(id: number, x: number, y: number, touch: boolean): boolean {
    if (this.down || this.others.size > 0) {
      this.others.add(id)
      if (this.press === 'still') this.press = 'drag'
      return false
    }
    this.down = { id, x, y, slop: touch ? SLOP.touch : SLOP.mouse }
    this.press = 'still'
    return true
  }

  /** It moves. */
  move(id: number, x: number, y: number): Press | null {
    const d = this.down
    if (d?.id === id && this.press === 'still' && Math.hypot(x - d.x, y - d.y) > d.slop) this.press = 'drag'
    return this.state
  }

  /** It has been down for a while. True if that makes it a hold. */
  hold(): boolean {
    if (this.state !== 'still') return false
    this.press = 'held'
    return true
  }

  /** It goes up at (x, y): what the press turned out to be, `still` being a click. Null for any other pointer. */
  end(id: number, x: number, y: number): Press | null {
    this.others.delete(id)
    if (this.down?.id !== id) return null
    const was = this.move(id, x, y)
    this.down = null
    return was
  }

  /** The browser took the pointer away. */
  cancel(id: number): void {
    this.others.delete(id)
    if (this.down?.id === id) this.down = null
  }
}
