import { useTissue } from '../../stores/simInterest'
import { StemDisc } from './cellular/StemDisc'
import { CellLens } from './cellular/CellLens'
import { SectionCameraRig } from './cellular/SectionCameraRig'
import { CENTER_SHIFT, LENS_X, SCENE_HEIGHT, SCENE_WIDTH } from './cellular/geometry'

/**
 * Cellular scale: a real stem cross-section.
 *
 * Left, the whole slice (pith, one band per growth ring, cambium, bark). Right,
 * a magnified strip of it at 3 o'clock showing the cells themselves dividing,
 * enlarging and hardening. Both are drawn from `simStore.tissue`, which is
 * stepped by the shared clock from the same weather and water status as the
 * rest of the plant, so drought, cold and shade show up here as slowed division,
 * small cells and narrow rings.
 */
export function CellularView() {
  useTissue()
  return (
    <group position={[CENTER_SHIFT, 0, 0]}>
      <SectionCameraRig width={SCENE_WIDTH} height={SCENE_HEIGHT} />
      <group position={[LENS_X, 0, 0]}>
        <CellLens />
      </group>
      <StemDisc />
    </group>
  )
}
