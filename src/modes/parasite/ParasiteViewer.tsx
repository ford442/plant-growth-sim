/**
 * Multi-scale viewer for parasite mode.
 *
 * Follows the same contract as the plant and gem viewers: nothing is stored
 * here, every frame reads the pure world out of `useParasiteStore.getState()`
 * and writes instance matrices. Scene coordinates are micrometres, scaled into
 * world units per view so one camera envelope covers all four scales.
 */

import { useParasiteStore } from '../../stores/parasiteStore'
import type { ParasiteViewScale } from '../../simulation/scales'
import { OrganelleView } from './OrganelleView'
import { CellSandboxView } from './CellSandboxView'
import { TissueSliceView } from './TissueSliceView'
import { FieldView } from './FieldView'
import { TissueScene } from './TissueView'
import { CellScene } from './CellView'
import { EnvironmentScene } from './EnvironmentView'
import { UNIT } from './units'

export function ParasiteViewer({ scale }: { scale: ParasiteViewScale }) {
  // During the environmental phase the host-side arrays still hold the previous
  // host's cells. Drawing them would contradict the "there is no host" hint, so
  // the tissue-side scenes stay unmounted until a host exists again.
  const inHost = useParasiteStore((s) => s.world.compartment !== 'environment')
  return (
    <group>
      {scale === 'tissue' && inHost && <TissueScene />}
      {scale === 'slice' && inHost && (
        <group scale={UNIT.slice}>
          <TissueSliceView />
        </group>
      )}
      {scale === 'cell' && inHost && <CellScene />}
      {scale === 'environment' && <EnvironmentScene />}
      {/* the arena is metres wide and has no host cells in it: it stands outside the tissue scales */}
      {scale === 'field' && (
        <group scale={UNIT.field}>
          <FieldView />
        </group>
      )}
      {/* the lytic sandbox is its own experiment: it does not need a host in the world */}
      {scale === 'sandbox' && (
        <group scale={UNIT.sandbox}>
          <CellSandboxView />
        </group>
      )}
      {scale === 'organelle' && (
        <group scale={UNIT.organelle}>
          <OrganelleView />
        </group>
      )}
    </group>
  )
}
