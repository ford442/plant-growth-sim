/**
 * The pointer over the bed: where it aims, and what a press does with the tool in hand.
 *
 * OrbitControls listens to the same element and turns the camera whatever the tool is. A press that
 * keeps still is the tool's (`gesture.ts`): a click acts; a hold pours, or on a touch screen, where
 * nothing hovers, shows what a tap there would do. Only a hold takes the camera's hand off the view.
 */
import * as THREE from 'three'
import type { RootState } from '@react-three/fiber'
import { toolsText as t } from '../../../i18n/tools'
import { inGarden } from '../../../simulation/ecosystem/gardening'
import { GARDEN_RADIUS } from '../../../simulation/ecosystem/volume'
import { stageOf } from '../../../simulation/LSystemMorph'
import { leafArea } from '../../../simulation/phenology'
import type { Individual } from '../../../simulation/plot'
import { newStroke, useSimStore } from '../../../stores/simStore'
import { useToolStore, type Aim } from '../../../stores/toolStore'
import { bedMagnification, heroScale } from '../drawing/heroScale'
import { getMorphedPlant } from '../drawing/MorphedPlant'
import { fell, follow, sowAt, water } from './act'
import { pourOn, type Can } from './can'
import { Gesture, HOLD_MS } from './gesture'
import { groundUnder, pickPlant, type Standing, type Vec3 } from './pick'
import { footOf, toCentimetre } from './spots'

/** Pixels beside a twig that still count as on it. */
const NEAR_PX = { mouse: 3, touch: 12 }
/** How far outside the bed the cursor still follows, to say that it is outside. */
const MARGIN = 1.5

/** A plant of the bed as `BedView` last drew it, but for its sway. */
export function standing(p: Individual): Standing {
  const plant = getMorphedPlant(p.species, stageOf(p.lsystemProgress), p.seed)
  const scale = heroScale(p.species, p.height, plant.top) * bedMagnification(p.height)
  return { id: p.id, x: p.x, z: p.z, yaw: p.yaw, scale, leafy: leafArea(p.phenology) > 0.05, plant }
}

const isTouch = (e: PointerEvent) => e.pointerType === 'touch'

/** The camera controls: what is used of them. */
export interface Controls {
  enabled: boolean
  addEventListener: (type: 'change', listener: () => void) => void
  removeEventListener: (type: 'change', listener: () => void) => void
}

/** Attach the tools to the canvas; nothing in front of `front` (metres, +z) is there. Returns the detach. */
export function listenToPointer(get: () => RootState, controls: Controls | null, front: number): () => void {
  const { gl, events } = get()
  const el = (events.connected as HTMLElement | undefined) ?? gl.domElement
  const tools = useToolStore.getState
  const gesture = new Gesture()
  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  let last: PointerEvent | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let can: Can | null = null

  const orbit = (enabled: boolean) => {
    if (controls) controls.enabled = enabled
  }

  const aimAt = (e: PointerEvent): Aim => {
    const { camera } = get()
    camera.updateMatrixWorld() // (the controls may have moved it since the last frame)
    const box = el.getBoundingClientRect()
    const [px, py] = [e.clientX - box.left, e.clientY - box.top]
    raycaster.setFromCamera(ndc.set((px / box.width) * 2 - 1, 1 - (py / box.height) * 2), camera)
    const [from, along] = [raycaster.ray.origin.toArray() as Vec3, raycaster.ray.direction.toArray() as Vec3]
    const ground = groundUnder(from, along)
    const spot = ground && ground.z <= front && Math.hypot(ground.x, ground.z) <= GARDEN_RADIUS + MARGIN ? toCentimetre(ground) : null
    const { tool } = tools()
    if (tool === 'plant' || tool === 'water') return { spot, over: null, px, py }
    const plot = useSimStore.getState().plot.filter((p) => p.z <= front)
    const radians = (2 * Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360)) / box.height
    const over = pickPlant(from, along, plot.map(standing), radians * NEAR_PX[isTouch(e) ? 'touch' : 'mouse'])
    return { spot, over: over ?? (spot && footOf(plot, spot)), px, py }
  }

  const act = ({ spot, over }: Aim) => {
    switch (tools().tool) {
      case 'look':
        return over && follow(over)
      case 'fell':
        return over && useSimStore.getState().ecosystem && fell(over)
      case 'plant':
        return spot && useSimStore.getState().ecosystem && sowAt(spot)
      case 'water':
        if (spot && canPour(spot)) {
          water(spot, newStroke())
          tools().say(t.watered)
        }
    }
  }
  const canPour = ({ x, z }: { x: number; z: number }) => useSimStore.getState().ecosystem !== null && inGarden(x, z)

  /** The press has kept still for a while. */
  const held = () => {
    if (!last) return
    const aim = aimAt(last)
    if (tools().tool === 'water') {
      if (!aim.spot || !canPour(aim.spot) || !gesture.hold()) return
      can = { stroke: newStroke(), poured: useSimStore.getState().steps }
      tools().setPouring(true)
      water(aim.spot, can.stroke)
      tools().say(t.watered)
    } else if (!gesture.hold()) return
    orbit(false)
    tools().setAim(aim)
  }
  const pourWithTheClock = useSimStore.subscribe(({ steps }) => {
    if (!can) return
    const next = pourOn(can, steps)
    can = next.can // before pouring, which comes back here
    const { aim } = tools()
    if (next.pours > 0 && aim?.spot) water(aim.spot, can.stroke, next.pours)
  })
  /** Another tool is taken up. A press begun with the last one does nothing more, and the view stays put until it is over. */
  const onTool = () => {
    if (gesture.state === 'still' || gesture.state === 'held') {
      clearTimeout(timer)
      can = null
      tools().setPouring(false)
      gesture.hold()
      orbit(false)
    }
    if (last && tools().aim) tools().setAim(aimAt(last))
  }
  const watchTool = useToolStore.subscribe((s, was) => {
    if (s.tool !== was.tool) onTool()
  })
  /** The hand comes off: whatever it held is let go. */
  const release = () => {
    clearTimeout(timer)
    can = null
    tools().setPouring(false)
    orbit(true)
  }

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    last = e
    if (!gesture.start(e.pointerId, e.clientX, e.clientY, isTouch(e))) {
      if (gesture.state === 'drag') tools().setAim(null)
      return
    }
    const wait = tools().tool === 'water' ? HOLD_MS.pour : isTouch(e) ? HOLD_MS.preview : null
    if (wait !== null) timer = setTimeout(held, wait)
  }
  const onMove = (e: PointerEvent) => {
    if (gesture.pointer !== null && gesture.pointer !== e.pointerId) return
    // another button turns or shifts the view
    if (gesture.pointer === null && e.buttons !== 0) return tools().setAim(null)
    last = e
    const press = gesture.move(e.pointerId, e.clientX, e.clientY)
    if (press === 'drag') {
      clearTimeout(timer)
      tools().setAim(null)
    } else if (press === 'held' || !isTouch(e)) tools().setAim(aimAt(e))
  }
  const onUp = (e: PointerEvent) => {
    const press = gesture.end(e.pointerId, e.clientX, e.clientY)
    if (press === null) return
    release()
    if (press === 'still') act(aimAt(e))
    if (isTouch(e)) tools().setAim(null)
  }
  const onCancel = (e: PointerEvent) => {
    if (gesture.pointer !== e.pointerId) return gesture.cancel(e.pointerId)
    gesture.cancel(e.pointerId)
    release()
    tools().setAim(null)
  }
  // the view glides on after a drag, under a mouse that is still: what is shown must be what a click would hit
  const onCamera = () => {
    if (last && !isTouch(last) && gesture.pointer === null && tools().aim) tools().setAim(aimAt(last))
  }
  const onLeave = () => {
    if (gesture.pointer === null) tools().setAim(null)
  }
  const onBlur = () => {
    if (gesture.pointer !== null) gesture.cancel(gesture.pointer)
    release()
  }
  // a long press is the tool's, not the browser's (the camera controls only see to it while they are on)
  const onMenu = (e: Event) => e.preventDefault()

  const cursor = () => {
    const { tool, aim } = tools()
    el.style.cursor = tool === 'plant' || tool === 'water' ? 'crosshair' : aim?.over ? 'pointer' : ''
  }
  const watchCursor = useToolStore.subscribe(cursor)
  cursor()

  controls?.addEventListener('change', onCamera)
  el.addEventListener('pointerdown', onDown)
  el.addEventListener('pointermove', onMove)
  el.addEventListener('pointerleave', onLeave)
  el.addEventListener('contextmenu', onMenu)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('blur', onBlur)
  return () => {
    controls?.removeEventListener('change', onCamera)
    el.removeEventListener('pointerdown', onDown)
    el.removeEventListener('pointermove', onMove)
    el.removeEventListener('pointerleave', onLeave)
    el.removeEventListener('contextmenu', onMenu)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('blur', onBlur)
    pourWithTheClock()
    watchCursor()
    watchTool()
    el.style.cursor = ''
    release()
    tools().setAim(null)
  }
}
