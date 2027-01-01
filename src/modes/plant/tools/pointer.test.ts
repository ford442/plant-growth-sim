/** The pointer over the bed, on a canvas that is only an event target: what a change of tool does to a press. */
import * as THREE from 'three'
import type { RootState } from '@react-three/fiber'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { morphFactor, stageOf } from '../../../simulation/LSystemMorph'
import { useSimStore } from '../../../stores/simStore'
import { useTimeStore } from '../../../stores/timeStore'
import { useToolStore } from '../../../stores/toolStore'
import { getMorphedPlant } from '../drawing/MorphedPlant'
import { HOLD_MS } from './gesture'
import { listenToPointer, type Controls } from './pointer'

const [WIDTH, HEIGHT] = [980, 644]
/** On the sunflower, and on bare ground, in pixels of the macro view as it opens. */
const SUNFLOWER = [489, 358] as const
const BARE = [608, 460] as const

const sim = () => useSimStore.getState()
const tools = () => useToolStore.getState()
const pours = () => sim().journal.events.reduce((n, e) => n + (e.kind === 'water' ? e.pours : 0), 0)

let canvas: EventTarget
let page: EventTarget
let controls: Controls
let detach: () => void

const fire = (target: EventTarget, type: string, [x, y]: readonly [number, number]) =>
  target.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: 'mouse', button: 0, buttons: type === 'pointerdown' ? 1 : 0, clientX: x, clientY: y }))

beforeEach(() => {
  vi.useFakeTimers()
  sim().startSeasons()
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(1)
  for (const p of sim().plot) {
    const plant = getMorphedPlant(p.species, stageOf(p.lsystemProgress), p.seed)
    plant.setMorph(morphFactor(p.lsystemProgress, plant.stage)) // (the view does this)
  }
  const camera = new THREE.PerspectiveCamera(45, WIDTH / HEIGHT, 0.1, 200)
  camera.position.set(0, 7.5, 13)
  camera.lookAt(0, 0.6, 0)
  canvas = Object.assign(new EventTarget(), { style: { cursor: '' }, getBoundingClientRect: () => ({ left: 0, top: 0, width: WIDTH, height: HEIGHT }) })
  page = new EventTarget()
  vi.stubGlobal('window', page)
  controls = { enabled: true, addEventListener: () => {}, removeEventListener: () => {} }
  detach = listenToPointer(() => ({ camera, gl: { domElement: canvas }, events: {} }) as unknown as RootState, controls, Infinity)
})
afterEach(() => {
  detach()
  tools().setTool('look')
  vi.unstubAllGlobals()
  vi.useRealTimers()
  sim().setEcosystem(false)
})

describe('taking up another tool', () => {
  it('stops a can that is held, and leaves the view alone until the hand is off', () => {
    tools().setTool('water')
    fire(canvas, 'pointerdown', BARE)
    vi.advanceTimersByTime(HOLD_MS.pour)
    sim().tick(0.1)
    sim().tick(0.1)
    sim().tick(0.1)
    const poured = pours()
    expect(poured).toBeGreaterThan(1)
    expect(tools().pouring).toBe(true)

    tools().setTool('look')
    expect(tools().pouring).toBe(false)
    for (let i = 0; i < 5; i++) sim().tick(0.1)
    expect(pours()).toBe(poured)
    expect(controls.enabled).toBe(false)
    fire(page, 'pointerup', BARE)
    expect(controls.enabled).toBe(true)
  })

  it('does not finish with it a press begun with the last one', () => {
    tools().setTool('water')
    fire(canvas, 'pointerdown', SUNFLOWER)
    tools().setTool('fell')
    vi.advanceTimersByTime(1000)
    fire(page, 'pointerup', SUNFLOWER)
    expect(sim().plot).toHaveLength(6)
    expect(pours()).toBe(0)
    // the next press is its own
    fire(canvas, 'pointerdown', SUNFLOWER)
    fire(page, 'pointerup', SUNFLOWER)
    expect(sim().plot).toHaveLength(5)
  })

  it('shows at once what it would do where the mouse rests', () => {
    const sunflower = sim().plot[0].id
    tools().setTool('plant')
    fire(canvas, 'pointermove', SUNFLOWER)
    expect(tools().aim?.over).toBeNull()
    tools().setTool('fell')
    expect(tools().aim?.over).toBe(sunflower)
    fire(canvas, 'pointerleave', SUNFLOWER)
    tools().setTool('look')
    expect(tools().aim).toBeNull()
  })
})
