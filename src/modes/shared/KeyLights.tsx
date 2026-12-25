import { useLayoutEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { KEY_LIGHT_DISTANCE, KEY_LIGHT_POSITION, KEY_LIGHT_SHADOW, STUDIO, describeRenderer, fitShadowRect, type Rgb, type ShadowRect, type SkyLight } from '../../rendering'
import { QUALITY } from '../../rendering/quality'
import { useQualityStore } from '../../stores/qualityStore'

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
  /**
   * The light of the moment, read every frame (plant mode: the climate's sun). Without one the
   * rig stands still.
   */
  sun?: () => SkyLight
}

const paint = (color: THREE.Color, [r, g, b]: Rgb) => color.setRGB(r, g, b, THREE.SRGBColorSpace)

/** The plant and gem rigs: a dim ambient, the key light (shadow settings in `rendering/createRenderer.ts`) and a sky/ground fill. */
export function KeyLights({ castShadow, hemisphere, shadowBounds, sun }: Props) {
  const light = useRef<THREE.DirectionalLight>(null)
  const ambient = useRef<THREE.AmbientLight>(null)
  const fill = useRef<THREE.HemisphereLight>(null)
  const lit = useRef<SkyLight>(STUDIO)
  const rect = useRef<ShadowRect>({ left: 0, right: 0, top: 0, bottom: 0 })

  const shadowSize = useQualityStore((s) => QUALITY[s.quality].shadowMapSize)
  const classic = describeRenderer(useThree((s) => s.gl)) === 'webgl'
  // The classic renderer only allocates a shadow map when there is none, so a new size needs
  // the old one gone. The node renderer's shadow node resizes its own.
  useLayoutEffect(() => {
    const shadow = light.current?.shadow
    if (!classic || !shadow?.map || shadow.map.width === shadowSize) return
    shadow.map.depthTexture?.dispose()
    shadow.map.dispose()
    shadow.map = null
  }, [shadowSize, classic])

  useFrame(() => {
    const now = sun?.() ?? STUDIO
    if (now !== lit.current && light.current && ambient.current && fill.current) {
      lit.current = now
      const [x, y, z] = now.direction
      if (now === STUDIO) light.current.position.set(...KEY_LIGHT_POSITION)
      else light.current.position.set(x, y, z).multiplyScalar(KEY_LIGHT_DISTANCE)
      light.current.intensity = now.key.intensity
      paint(light.current.color, now.key.color)
      ambient.current.intensity = now.ambient
      const [sky, ground, intensity] = hemisphere
      if (now === STUDIO) {
        fill.current.color.set(sky)
        fill.current.groundColor.set(ground)
        fill.current.intensity = intensity
      } else {
        paint(fill.current.color, now.hemisphere.sky)
        paint(fill.current.groundColor, now.hemisphere.ground)
        fill.current.intensity = now.hemisphere.intensity
      }
    }
    if (!light.current || !castShadow || !shadowBounds || shadowBounds.isEmpty()) return
    const { shadow } = light.current
    const camera = shadow.camera
    const { left, right, top, bottom } = fitShadowRect(shadowBounds.min, shadowBounds.max, rect.current, now.direction)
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
      <ambientLight ref={ambient} intensity={0.35} />
      <directionalLight
        ref={light}
        position={KEY_LIGHT_POSITION}
        intensity={1.2}
        castShadow={castShadow}
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-camera-left={-KEY_LIGHT_SHADOW.extent}
        shadow-camera-right={KEY_LIGHT_SHADOW.extent}
        shadow-camera-top={KEY_LIGHT_SHADOW.extent}
        shadow-camera-bottom={-KEY_LIGHT_SHADOW.extent}
        shadow-camera-near={KEY_LIGHT_SHADOW.near}
        shadow-camera-far={KEY_LIGHT_SHADOW.far}
        shadow-bias={KEY_LIGHT_SHADOW.bias}
        shadow-normalBias={KEY_LIGHT_SHADOW.normalBias}
      />
      <hemisphereLight ref={fill} args={hemisphere} />
    </>
  )
}
