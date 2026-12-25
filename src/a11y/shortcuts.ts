/** What a key does, as a pure function, so the rules can be tested without a DOM. */

export type ShortcutAction =
  | { kind: 'toggle' }
  | { kind: 'speed'; direction: -1 | 1 }
  | { kind: 'scale'; index: number }
  | { kind: 'help' }

export interface KeyContext {
  key: string
  /** Ctrl, Alt or Meta is down: the browser's or the system's shortcut, not ours. */
  modified: boolean
  /** Where the key went: a place text is typed, a control that uses Space itself, or anywhere else. */
  target: 'typing' | 'control' | 'other'
}

export function shortcutFor({ key, modified, target }: KeyContext): ShortcutAction | null {
  if (modified || target === 'typing') return null
  if (key === ' ') return target === 'control' ? null : { kind: 'toggle' }
  if (key === '[') return { kind: 'speed', direction: -1 }
  if (key === ']') return { kind: 'speed', direction: 1 }
  if (key === '?') return { kind: 'help' }
  // the issue asks for 1–6; parasite mode has seven views, so every digit works
  if (/^[1-9]$/.test(key)) return { kind: 'scale', index: Number(key) - 1 }
  return null
}

export const SPEED_STEPS = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2, 3] as const

/** The next speed step up or down from `speed`; the ends stay put. */
export function nextSpeed(speed: number, direction: -1 | 1): number {
  const eps = 1e-6
  const next =
    direction > 0 ? SPEED_STEPS.find((s) => s > speed + eps) : [...SPEED_STEPS].reverse().find((s) => s < speed - eps)
  return next ?? speed
}

/** Which kind of target an element is. */
export function targetKind(el: { tagName: string; type?: string; isContentEditable?: boolean; role?: string | null }): KeyContext['target'] {
  if (el.isContentEditable) return 'typing'
  const tag = el.tagName.toUpperCase()
  if (tag === 'TEXTAREA' || tag === 'SELECT') return 'typing'
  if (tag === 'INPUT') {
    // a slider does nothing with Space; a box or a button does
    if (el.type === 'range') return 'other'
    return el.type === 'checkbox' || el.type === 'radio' || el.type === 'button' || el.type === 'file' ? 'control' : 'typing'
  }
  if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return 'control'
  return el.role === 'button' || el.role === 'tab' || el.role === 'radio' ? 'control' : 'other'
}
