/**
 * Plant mode's per-mode components: header picker, scene, sidebar, viewport overlay.
 * Imported statically by `./index.ts` (plant mode is the first paint); gem and parasite
 * have the same four exports behind a dynamic import.
 */
import { lazy, Suspense } from 'react'
import { PlantViewer } from '../../components/PlantViewer'
import { LessonsPanel } from '../../components/learn/LessonsPanel'
import { StatusAnnouncer } from '../../components/learn/StatusAnnouncer'
import { BedPanel } from '../../components/BedPanel'
import { GardenPanel } from '../../components/garden/GardenPanel'
import { LeafHud, LeafPanel } from '../../components/LeafPanel'
import { RendererPanel } from '../../components/RendererPanel'
import { SeasonHud } from '../../components/SeasonHud'
import { SoilPanel } from '../../components/SoilPanel'
import { TissueHud, TissuePanel } from '../../components/TissuePanel'
import { WeatherPanel } from '../../components/WeatherPanel'
import { SOIL_PROFILES } from '../../simulation/SoilField'
import type { ViewScale } from '../../simulation/scales'
import { usePlantViewStore } from '../../stores/plantViewStore'
import { useSimStore } from '../../stores/simStore'
import { useTimeStore } from '../../stores/timeStore'
import { plantSceneBounds } from '../../components/plant/sceneBounds'
import { plantSun } from '../../components/plant/plantSun'
import { SunRig } from '../../components/plant/SunRig'
import { useViewedRecord } from '../../components/plant/viewedHistory'
import { KeyLights } from '../shared/KeyLights'
import type { ScaleProps } from '../types'
import { announcePlant } from '../../explain/plantNow'
import { PLANT_LESSON_LIST } from './lessonList'
import { PlantControls } from './PlantControls'
import { m } from '../../i18n'

export { SpeciesSelector as Selector } from '../../components/SpeciesSelector'

/** The charts are below the fold: a small file of their own, asked for after the first paint. */
const GrowthPanel = lazy(() => import('./growth/GrowthPanel').then((module) => ({ default: module.GrowthPanel })))

const sunNow = () => plantSun.current

export function Scene({ scale }: ScaleProps<ViewScale>) {
  const soilOverlay = usePlantViewStore((s) => s.soilOverlay)
  const soilFlow = usePlantViewStore((s) => s.soilFlow)
  return (
    <>
      {/* first: it sets the light everything below reads. The cross-sections are specimens under a lamp. */}
      {scale !== 'cellular' && scale !== 'leaf' && <SunRig />}
      {/* the plants cast onto the ground, in the views that draw one */}
      <KeyLights castShadow={scale === 'architecture' || scale === 'macro' || scale === 'garden'} hemisphere={['#87ceeb', '#2d4a2d', 0.4]} shadowBounds={plantSceneBounds} sun={sunNow} />
      <PlantViewer scale={scale} soilOverlay={soilOverlay} soilFlow={soilFlow} />
    </>
  )
}

export function Sidebar({ scale }: ScaleProps<ViewScale>) {
  const soilOverlay = usePlantViewStore((s) => s.soilOverlay)
  const setSoilOverlay = usePlantViewStore((s) => s.setSoilOverlay)
  const soilFlow = usePlantViewStore((s) => s.soilFlow)
  const setSoilFlow = usePlantViewStore((s) => s.setSoilFlow)
  return (
    <>
      <PlantControls />
      <LessonsPanel lessons={PLANT_LESSON_LIST} />
      {scale === 'garden' && <GardenPanel />}
      <BedPanel />
      <WeatherPanel />
      <Suspense fallback={<div className="panel growth-wait" />}>
        <GrowthPanel />
      </Suspense>
      <RendererPanel />
      {scale === 'leaf' && <LeafPanel />}
      {scale === 'cellular' && <TissuePanel />}
      {scale === 'roots' && <SoilPanel overlay={soilOverlay} onOverlay={setSoilOverlay} flow={soilFlow} onFlow={setSoilFlow} />}
    </>
  )
}

export function ViewportOverlay({ scale }: ScaleProps<ViewScale>) {
  return (
    <>
      <StatusAnnouncer read={announcePlant} />
      {scale === 'leaf' && <LeafHud />}
      {scale === 'cellular' && <TissueHud />}
      <PlantHud scale={scale} />
      {/* the cross-sections reach up to where the dial would hang */}
      <SeasonHud compact={scale === 'cellular' || scale === 'leaf'} />
      {(scale === 'architecture' || scale === 'roots') && <HistoryBadge />}
    </>
  )
}

function PlantHud({ scale }: ScaleProps<ViewScale>) {
  const species = useSimStore((s) => s.species)
  const soilProfile = useSimStore((s) => s.soilProfile)
  const isPlaying = useTimeStore((s) => s.isPlaying)
  return (
    <div className="hud">
      <div className="hud-item">
        <span className="label">{m.hud.species}</span>
        <span className="value">{m.explain.plant.name[species]}</span>
      </div>
      <div className="hud-item hud-view">
        <span className="label">{m.hud.view}</span>
        <span className="value">{m.views.plant[scale].label.toLowerCase()}</span>
      </div>
      <div className="hud-item">
        <span className="label">{m.hud.soil}</span>
        <span className="value">{SOIL_PROFILES[soilProfile].name}</span>
      </div>
      <div className="hud-item">
        <span className="label">{m.hud.sim}</span>
        <span className={`value ${isPlaying ? 'playing' : ''}`}>{isPlaying ? m.hud.running : m.hud.paused}</span>
      </div>
    </div>
  )
}

/** Says so when the hero plant on screen is a day from the timeline rather than the live one. */
function HistoryBadge() {
  const viewed = useViewedRecord()
  if (!viewed) return null
  return <div className="history-badge">{m.timeline.badge(viewed.day)}</div>
}
