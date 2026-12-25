import { describe, expect, it } from 'vitest'
import { nextSpeed, shortcutFor, targetKind, type KeyContext } from './shortcuts'

const press = (key: string, target: KeyContext['target'] = 'other', modified = false) => shortcutFor({ key, target, modified })

describe('keyboard shortcuts', () => {
  it('maps Space, the brackets, the digits and ?', () => {
    expect(press(' ')).toEqual({ kind: 'toggle' })
    expect(press('[')).toEqual({ kind: 'speed', direction: -1 })
    expect(press(']')).toEqual({ kind: 'speed', direction: 1 })
    expect(press('1')).toEqual({ kind: 'scale', index: 0 })
    expect(press('7')).toEqual({ kind: 'scale', index: 6 })
    expect(press('?')).toEqual({ kind: 'help' })
    expect(press('0')).toBeNull()
    expect(press('a')).toBeNull()
  })

  it('leaves Space to a focused button, and everything to a text field or a browser shortcut', () => {
    expect(press(' ', 'control')).toBeNull()
    expect(press('1', 'control')).toEqual({ kind: 'scale', index: 0 })
    for (const key of [' ', '[', '1', '?']) {
      expect(press(key, 'typing')).toBeNull()
      expect(press(key, 'other', true)).toBeNull()
    }
  })

  it('knows what kind of element the key went to', () => {
    expect(targetKind({ tagName: 'BODY' })).toBe('other')
    expect(targetKind({ tagName: 'CANVAS' })).toBe('other')
    expect(targetKind({ tagName: 'INPUT', type: 'range' })).toBe('other')
    expect(targetKind({ tagName: 'INPUT', type: 'text' })).toBe('typing')
    expect(targetKind({ tagName: 'SELECT' })).toBe('typing')
    expect(targetKind({ tagName: 'INPUT', type: 'checkbox' })).toBe('control')
    expect(targetKind({ tagName: 'BUTTON' })).toBe('control')
    expect(targetKind({ tagName: 'DIV', role: 'tab' })).toBe('control')
  })

  it('steps the speed through fixed values and stops at the ends', () => {
    expect(nextSpeed(0.5, 1)).toBe(1)
    expect(nextSpeed(0.5, -1)).toBe(0.25)
    expect(nextSpeed(0.7, 1)).toBe(1)
    expect(nextSpeed(3, 1)).toBe(3)
    expect(nextSpeed(0.05, -1)).toBe(0.05)
  })
})
