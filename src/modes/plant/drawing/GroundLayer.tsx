import { Suspense, lazy } from 'react'
import { GARDEN_WIDTH } from '../../../simulation/ecosystem/volume'

const Ground = lazy(() => import('./ground/Ground'))

export interface GroundProps {
  /** The top of the garden's block, as far as `front` (metres, +z): square and with an edge. Without, a disk that fades out. */
  block?: { front: number } | undefined
  /** The scene's middle is the focused plant, not the bed's: draw the ground it stands on. */
  aroundFocus?: boolean
}

/** The ground the outdoor views share, and plain earth in its shape until its chunk is there. */
export function GroundLayer(props: GroundProps) {
  const { block } = props
  const half = GARDEN_WIDTH / 2
  return (
    <Suspense
      fallback={
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, block ? (block.front - half) / 2 : 0]} receiveShadow>
          {block ? <planeGeometry args={[GARDEN_WIDTH, block.front + half]} /> : <circleGeometry args={[half, 64]} />}
          <meshStandardMaterial color="#3a2c1e" roughness={0.95} />
        </mesh>
      }
    >
      <Ground {...props} />
    </Suspense>
  )
}
