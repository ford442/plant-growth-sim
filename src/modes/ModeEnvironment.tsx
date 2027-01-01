import { memo, type ComponentType } from 'react'
import { Environment } from '@react-three/drei'
import { envUrl } from './environment'

/**
 * A mode's fixed environment map. Memoised because drei's `<Environment>` takes `scene.environment`
 * back every time it renders: without this each render of `App` (a paused scene going to sleep is
 * one) threw out the sky that `SunRig` had baked.
 */
export const ModeEnvironment = memo(function ModeEnvironment({ file, Extras }: { file: string; Extras: ComponentType | null }) {
  return <Environment files={envUrl(file)}>{Extras && <Extras />}</Environment>
})
