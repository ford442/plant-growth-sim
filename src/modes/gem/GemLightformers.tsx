import { Lightformer } from '@react-three/drei'

/**
 * Studio light panels — rendered only into the environment map, so they
 * show up as crisp facet reflections without cluttering the scene. Passed to
 * `<Environment>` as its children (see `modes/gem`); a file of its own so the
 * gem mode's definition can name it without pulling in the gem viewer.
 */
export function GemLightformers() {
  return (
    <>
      <Lightformer form="rect" intensity={6} position={[-5, 4, -3]} scale={[2.5, 7, 1]} target={[0, 1, 0]} />
      <Lightformer form="rect" intensity={4} position={[5, 3, 2]} scale={[2, 6, 1]} target={[0, 1, 0]} color="#e4dcff" />
      <Lightformer form="ring" intensity={3} position={[0, 8, 0]} scale={5} rotation-x={Math.PI / 2} />
      <Lightformer form="rect" intensity={2} position={[0, 1, 7]} scale={[8, 1.2, 1]} target={[0, 1, 0]} />
    </>
  )
}
