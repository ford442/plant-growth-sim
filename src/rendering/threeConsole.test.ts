import { createRoot } from '@react-three/fiber'
import * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installThreeConsole, SILENCED } from './threeConsole'

/** As much of a canvas as `createRoot` touches before anything is rendered. */
const canvas = () => ({}) as HTMLCanvasElement

describe('three console filter', () => {
  const restore = THREE.getConsoleFunction()
  afterEach(() => {
    THREE.setConsoleFunction(restore)
    vi.restoreAllMocks()
  })

  it('is still needed: a new R3F root makes a deprecated THREE.Clock', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    createRoot(canvas())
    // if this fails, R3F (or three) has moved on: delete threeConsole.ts, or update its message
    expect(warn).toHaveBeenCalledWith(SILENCED)
  })

  it('drops that warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    installThreeConsole()
    createRoot(canvas())
    expect(warn).not.toHaveBeenCalled()
  })

  it('prints everything else as three would', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    installThreeConsole()
    THREE.warn('Renderer: something else', 7)
    THREE.error('Clock: a different complaint')
    THREE.warn('TSL: in a node', { isStackTrace: true, getError: (m: string) => `${m} (traced)`, getLocation: () => 'here' })
    expect(warn.mock.calls).toEqual([['THREE.Renderer: something else', 7], ['THREE.TSL: in a node here (traced)']])
    expect(error.mock.calls).toEqual([['THREE.Clock: a different complaint']])
  })
})
