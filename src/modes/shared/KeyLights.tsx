import { KEY_LIGHT_SHADOW } from '../../rendering'

interface Props {
  /** Only plant mode: the plant casts onto the ground disk. Gem has no ground to shadow. */
  castShadow: boolean
  /** Sky colour, ground colour, intensity. */
  hemisphere: [sky: string, ground: string, intensity: number]
}

/** The plant and gem rigs: a dim ambient, the key light (shadow settings in `rendering/createRenderer.ts`) and a sky/ground fill. */
export function KeyLights({ castShadow, hemisphere }: Props) {
  return (
    <>
      <ambientLight intensity={0.35} />
      <directionalLight
        position={[8, 12, 5]}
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
