import { Html } from '@react-three/drei'

const SHIFT = { centre: 'translate(-50%, -50%)', start: 'translate(0, -50%)', below: 'translate(-50%, 2px)' } as const

/**
 * A caption over the drawing: centred on `at`, starting there (`start`) or hanging below it (`below`).
 * Neither it nor the drawing is in the scene's fog: a small screen views them from further away.
 */
export function Caption({ at, place = 'centre', title = false, color, children }: { at: [number, number]; place?: 'centre' | 'start' | 'below'; title?: boolean; color?: string; children: string }) {
  return (
    <group position={[at[0], at[1], 0.1]}>
      <Html zIndexRange={[20, 0]} style={{ pointerEvents: 'none', transform: SHIFT[place] }}>
        <div className={color ? 'tissue-label' : `tissue-label tissue-label-dim${title ? ' leaf-title' : ''}`} style={color ? { color } : undefined}>
          {children}
        </div>
      </Html>
    </group>
  )
}

/** A bar `um` micrometres long, its length under it. */
export function ScaleBar({ at, um, scale }: { at: [number, number]; um: number; scale: number }) {
  return (
    <group position={[at[0], at[1], 0.05]}>
      <mesh>
        <planeGeometry args={[um * scale, 0.045]} />
        <meshBasicMaterial color="#cfe3cf" fog={false} toneMapped={false} />
      </mesh>
      <Caption at={[0, -0.03]} place="below">{`${um} µm`}</Caption>
    </group>
  )
}
