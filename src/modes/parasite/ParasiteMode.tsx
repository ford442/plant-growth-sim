/**
 * Parasite mode's per-mode components. The one dynamic-import target of `./index.ts`: the world
 * simulation, its stores, the six viewers, the game layer and the cyst garden all live in this
 * chunk, so a plant-only session never downloads them.
 */
import { lazy, Suspense } from 'react'
import { LessonsPanel } from '../../components/learn/LessonsPanel'
import { StatusAnnouncer } from '../../components/learn/StatusAnnouncer'
import { announceParasite } from '../../explain/parasiteNow'
import { HostPanel, ObjectivePanel, ParasiteInfoPanel, ParasiteViewportHint } from '../../components/ParasitePanels'
import { ParasiteCameraRig, ParasiteLights, ParasiteViewer } from '../../components/ParasiteViewer'
import { CampaignPanel } from '../../components/parasite/CampaignPanel'
import { FieldHud } from '../../components/parasite/FieldHud'
import { FieldPanel } from '../../components/parasite/FieldPanel'
import { GameHud, ObjectiveModal } from '../../components/parasite/GameHud'
import { LyticPanel, LyticTimeline } from '../../components/parasite/LyticPanels'
import { SliceOverlay, SlicePanel } from '../../components/parasite/SlicePanels'
import type { ParasiteViewScale } from '../../simulation/scales'
import type { ScaleProps } from '../types'
import { LyticHud, ParasiteHud } from './Hud'
import { PARASITE_LESSON_LIST } from './lessons'
import { ParasiteControls } from './ParasiteControls'
import './runtime'

export { ParasiteSelector as Selector } from '../../components/ParasiteSelector'

/**
 * `?debug=1` adds a Leva panel for the objective thresholds. Lazy, so `leva`
 * is fetched only when the switch is on and stays out of the default bundle.
 */
const TuningPanel = lazy(() => import('../../components/parasite/TuningPanel'))
const DEBUG_TUNING =
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')

export function Scene({ scale }: ScaleProps<ParasiteViewScale>) {
  return (
    <>
      <ParasiteLights />
      <ParasiteCameraRig scale={scale} />
      <ParasiteViewer scale={scale} />
    </>
  )
}

export function Sidebar({ scale }: ScaleProps<ParasiteViewScale>) {
  return (
    <>
      <ParasiteControls />
      <LessonsPanel lessons={PARASITE_LESSON_LIST} />
      {scale === 'sandbox' ? (
        <LyticPanel />
      ) : (
        <>
          <ObjectivePanel />
          <CampaignPanel />
          <HostPanel />
          {scale === 'slice' && <SlicePanel />}
          {scale === 'field' && <FieldPanel />}
          <ParasiteInfoPanel scale={scale} />
        </>
      )}
    </>
  )
}

export function ViewportOverlay({ scale }: ScaleProps<ParasiteViewScale>) {
  return (
    <>
      <StatusAnnouncer read={announceParasite} />
      {scale !== 'sandbox' && (
        <>
          <GameHud />
          <ObjectiveModal />
          {DEBUG_TUNING && (
            <Suspense fallback={null}>
              <TuningPanel />
            </Suspense>
          )}
        </>
      )}
      <ParasiteViewportHint scale={scale} />
      {scale === 'sandbox' && <LyticTimeline />}
      {scale === 'slice' && <SliceOverlay />}
      {scale === 'sandbox' ? <LyticHud /> : scale === 'field' ? <FieldHud /> : <ParasiteHud scale={scale} />}
    </>
  )
}
