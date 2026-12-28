import { useEffect, useMemo, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { STUDIO, blendSky, describeRenderer, skyDistance, skyLight, type SkyLight } from '../../../rendering'
import { useSimStore } from '../../../stores/simStore'
import { useTimeStore } from '../../../stores/timeStore'
import { easeFraction } from './cameraFit'
import { plantSun } from './plantSun'
import { createSky, type Sky } from './skyMaterial'

/** Seconds the light takes to close most of the gap to where it should be: cloud and a change of speed fade in. */
const SKY_TAU = 0.4
/** Close enough to stop easing, so a paused scene repaints nothing. */
const SETTLED = 1e-3

/**
 * The climate's light on the plant views: works out {@link plantSun} for the frame and paints
 * the sky, the fog and the strength of the environment map with it. Mount it before anything
 * that reads `plantSun`. With manual weather there is no sky and the light is the studio's.
 */
export function SunRig() {
  const scene = useThree((s) => s.scene)
  const nodeRenderer = describeRenderer(useThree((s) => s.gl)) !== 'webgl'
  const manual = useSimStore((s) => s.climate.manual)
  const classic = useMemo(createSky, [])
  const [node, setNode] = useState<Sky | null>(null)

  useEffect(() => () => classic.dispose(), [classic])
  useEffect(() => {
    if (!nodeRenderer) return
    let alive = true
    let created: Sky | null = null
    // dynamic: keeps three/webgpu + three/tsl out of the WebGL-only bundle path
    import('./tsl/skyNodeMaterial')
      .then((m) => {
        if (!alive) return
        created = m.createNodeSky()
        setNode(created)
      })
      .catch((err) => console.warn('[Sky] TSL sky unavailable — keeping the plain gradient', err))
    return () => {
      alive = false
      created?.dispose()
      setNode(null)
    }
  }, [nodeRenderer])
  const sky = node ?? classic

  // what this rig changed on the scene goes back when it leaves
  useEffect(() => {
    const fog = scene.fog?.color.clone()
    const environment = scene.environmentIntensity
    return () => {
      if (fog) scene.fog?.color.copy(fog)
      scene.environmentIntensity = environment
      plantSun.current = STUDIO
    }
  }, [scene, manual])

  const painted = useMemo<{ light: SkyLight | null; sky: Sky | null }>(() => ({ light: null, sky: null }), [])
  useFrame((state, dt) => {
    if (manual) {
      plantSun.current = STUDIO
      return
    }
    const target = skyLight(useSimStore.getState().climate, useTimeStore.getState().speed)
    const now = plantSun.current
    if (now === STUDIO || skyDistance(now, target) < SETTLED) {
      if (now === STUDIO || skyDistance(now, target) > 0) plantSun.current = target
    } else plantSun.current = blendSky(now, target, easeFraction(dt, SKY_TAU))

    sky.mesh.position.copy(state.camera.position)
    const light = plantSun.current
    if (painted.light === light && painted.sky === sky) return
    painted.light = light
    painted.sky = sky
    sky.update(light)
    // distance fades into the haze just under the horizon
    scene.fog?.color.setRGB(light.horizon[0] * 0.4, light.horizon[1] * 0.4, light.horizon[2] * 0.4, THREE.SRGBColorSpace)
    scene.environmentIntensity = light.environment
  })

  return manual ? null : <primitive key={sky.mesh.uuid} object={sky.mesh} />
}
