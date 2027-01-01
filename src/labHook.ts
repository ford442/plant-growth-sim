/**
 * The handle the browser tests hold the app by, installed only for `?e2e=1`.
 *
 * It starts the session paused and stills the decorative motion, so a picture depends only on
 * how many steps were run, and it runs those through the same driver the clock uses.
 */
import type { LabHook } from './labHookTypes'
import { capturePng } from './rendering/capture'
import { environmentName, frameStats, renderIdle } from './rendering/frameStats'
import { motion } from './rendering/motion'
import { tickSimulations } from './stores/clockDriver'
import { useRendererStore } from './stores/rendererStore'
import { useSimStore } from './stores/simStore'
import { useTimeStore } from './stores/timeStore'

/** One frame of a steady 60 fps: every run is the same sequence of ticks, so the same state. */
const FRAME_SECONDS = 1 / 60

const lab: LabHook = {
  renderer: () => useRendererStore.getState().active,
  depth: () => useRendererStore.getState().depth,
  frames: () => frameStats.frames,
  idle: renderIdle,
  environment: environmentName,
  run: (seconds) => {
    const { speed } = useTimeStore.getState()
    useTimeStore.setState({ isPlaying: true, speed: 1 })
    // synchronous, so the real clock cannot slip a frame of its own in between
    for (let i = 0; i < Math.round(seconds / FRAME_SECONDS); i++) tickSimulations(FRAME_SECONDS)
    useTimeStore.setState({ isPlaying: false, speed })
  },
  steps: () => useSimStore.getState().steps,
  capture: async () => {
    const blob = await capturePng()
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  },
}

export function installLabHook(search: string): void {
  if (!new URLSearchParams(search).has('e2e')) return
  motion.still = true
  useTimeStore.getState().pause()
  window.__lab = lab
}
