import { describe, expect, it } from 'vitest'
import { createPlantSession, applyPlantEvent, type PlantSession } from './plantSession'
import { isToolEvent, MAX_UNDO, UndoStack, type ToolEvent } from './undoStack'

const bed = (): PlantSession =>
  createPlantSession(
    { species: 'rose', soilProfile: 'loam', weather: { temperature: 20, humidity: 0.6, light: 0.8, precipitation: 3, wind: 1 }, ecosystem: true },
    { nx: 16, nz: 16, nk: 8 },
  )
const sow = (x: number): ToolEvent => ({ kind: 'sow', species: 'fern', x, z: 5 })
const water: ToolEvent = { kind: 'water', x: 0, z: 0, pours: 1 }

describe('the undo stack', () => {
  it('gives back the session from just before each action, the last first', () => {
    const stack = new UndoStack<PlantSession>()
    const a = bed()
    stack.push(a, sow(0), 1)
    const b = { ...applyPlantEvent(a, sow(0)), steps: 9 }
    stack.push(b, water, 2)
    expect(stack.top).toEqual({ kind: 'water', step: 9 })
    expect(stack.pop()).toEqual(b)
    expect(stack.top).toEqual({ kind: 'sow', step: 0 })
    expect(stack.pop()).toEqual(a)
    expect(stack.top).toBeNull()
    expect(stack.pop()).toBeNull()
  })

  it('takes one held can as one action', () => {
    const stack = new UndoStack<PlantSession>()
    const a = bed()
    for (let i = 0; i < 5; i++) stack.push({ ...a, steps: i }, water, 7)
    stack.push({ ...a, steps: 5 }, water, 8)
    expect(stack.pop()!.steps).toBe(5)
    expect(stack.pop()!.steps).toBe(0)
    expect(stack.top).toBeNull()
  })

  it('keeps the soil as it was, though the engine goes on writing into the arrays it had', () => {
    const stack = new UndoStack<PlantSession>()
    const a = bed()
    const was = a.ecosystem!.fields.water.slice()
    stack.push(a, water, 1)
    a.ecosystem!.fields.water.fill(0)
    expect(stack.pop()!.ecosystem!.fields.water).toEqual(was)
  })

  it('forgets the oldest beyond its size', () => {
    const stack = new UndoStack<PlantSession>()
    const a = { ...bed(), ecosystem: null }
    for (let i = 0; i < MAX_UNDO + 3; i++) stack.push({ ...a, steps: i }, sow(0), i)
    let n = 0
    let oldest: PlantSession | null = null
    for (let s = stack.pop(); s; s = stack.pop()) [n, oldest] = [n + 1, s]
    expect(n).toBe(MAX_UNDO)
    expect(oldest!.steps).toBe(3)
  })

  it('is for the tools alone', () => {
    expect(isToolEvent({ kind: 'remove', id: 'p1' })).toBe(true)
    expect(isToolEvent({ kind: 'focus', id: 'p1' })).toBe(false)
  })
})
