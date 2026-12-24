import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type * as THREE from 'three'
import { KEY_LIGHT_POSITION, KEY_LIGHT_SHADOW, fitShadowRect, type ShadowRect } from '../../rendering'

interface Props {
  /** Only plant mode: the plant casts onto the ground disk. Gem has no ground to shadow. */
  castShadow: boolean
  /** Sky colour, ground colour, intensity. */
  hemisphere: [sky: string, ground: string, intensity: number]
  /**
   * What casts, in scene units: a box its view rewrites every frame. The shadow frustum is fitted
   * to it, so the whole map covers the plants however small or tall they are. Without one (or
   * while it is empty) the frustum keeps its fixed extent.
   */
  shadowBounds?: THREE.Box3
}

/** The plant and gem rigs: a dim ambient, the key light (shadow settings in `rendering/createRenderer.ts`) and a sky/ground fill. */
export function KeyLights({ castShadow, hemisphere, shadowBounds }: Props) {
  const light = useRef<THREE.DirectionalLight>(null)
  const rect = useRef<ShadowRect>({ left: 0, right: 0, top: 0, bottom: 0 })

  useFrame(() => {
    if (!light.current || !castShadow || !shadowBounds || shadowBounds.isEmpty()) return
    const { shadow } = light.current
    const camera = shadow.camera
    const { left, right, top, bottom } = fitShadowRect(shadowBounds.min, shadowBounds.max, rect.current)
    if (camera.left === left && camera.right === right && camera.top === top && camera.bottom === bottom) return
    camera.left = left
    camera.right = right
    camera.top = top
    camera.bottom = bottom
    camera.updateProjectionMatrix()
    // a bias is a distance: what is a hair on a tree would lift a seedling's shadow off its stem
    shadow.normalBias = (KEY_LIGHT_SHADOW.normalBias * Math.max(right - left, top - bottom)) / (2 * KEY_LIGHT_SHADOW.extent)
  })

  return (
    <>
      <ambientLight intensity={0.35} />
      <directionalLight
        ref={light}
        position={KEY_LIGHT_POSITION}
        intensity={1.2}
        castShadow={castShadow}
        shadow-mapSize={KEY_LIGHT_SHADOW.mapSize}
        shadow-camera-left={-KEY_LIGHT_SHADOW.extent}
        shadow-camera-right={KEY_LIGHT_SHADOW.extent}
        shadow-camera-top={KEY_LIGHT_SHADOW.extent}
        shadow-camera-bottom={-KEY_LIGHT_SHADOW.extent}
        shadow-camera-near={KEY_LIGHT_SHADOW.near}
        shadow-camera-far={KEY_LIGHT_SHADOW.far}
        shadow-bias={KEY_LIGHT_SHADOW.bias}
        shadow-normalBias={KEY_LIGHT_SHADOW.normalBias}
      />
      <hemisphereLight args={hemisphere} />
    </>
  )
}
