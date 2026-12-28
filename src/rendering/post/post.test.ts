import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import type * as THREE from 'three'
import { MODE_LIST } from '../../modes/registry'
import { QUALITY_TIERS } from '../quality'
import { renderFrame, setFrameRenderer } from './frameRenderer'
import { postDisabled, postSettings, type PostSpec } from './settings'

const both: PostSpec = { ao: { radius: 0.3, strength: 0.5 }, bloom: { threshold: 0.4, strength: 1 } }

describe('postSettings', () => {
  it('does nothing at all at low, and for a view that asks for nothing', () => {
    expect(postSettings(both, 'low')).toBeNull()
    for (const tier of QUALITY_TIERS) expect(postSettings(null, tier)).toBeNull()
  })

  it('gives a better tier more samples of the same effect', () => {
    const medium = postSettings(both, 'medium')
    const high = postSettings(both, 'high')
    expect(medium?.ao).toMatchObject(both.ao!)
    expect(high!.ao!.samples).toBeGreaterThan(medium!.ao!.samples)
    expect(high?.bloom).toEqual(both.bloom)
  })

  it('runs only what the view has', () => {
    expect(postSettings({ ao: both.ao! }, 'high')?.bloom).toBeNull()
    expect(postSettings({ bloom: both.bloom! }, 'high')?.ao).toBeNull()
  })

  it('is turned off by the page address', () => {
    expect(postDisabled('?post=off')).toBe(true)
    expect(postDisabled('?post=on')).toBe(false)
    expect(postDisabled('')).toBe(false)
  })
})

describe('the views', () => {
  it('hand over the same settings object every time, so a frame never rebuilds the pass', () => {
    for (const mode of MODE_LIST) for (const { id } of mode.tabs) expect(mode.postFor(id), `${mode.id}/${id}`).toBe(mode.postFor(id))
  })

  it('leave drawings and data views alone', () => {
    const post = (mode: string, scale: string) => MODE_LIST.find((m) => m.id === mode)!.postFor(scale)
    for (const [mode, scale] of [['plant', 'leaf'], ['plant', 'cellular'], ['plant', 'roots'], ['gem', 'lattice'], ['parasite', 'field']] as const) expect(post(mode, scale)).toBeNull()
    // a plant reflects, it does not glow
    for (const { id } of MODE_LIST.find((m) => m.id === 'plant')!.tabs) expect(post('plant', id)?.bloom).toBeUndefined()
  })
})

describe('AO sampling', () => {
  it('sends no two samples of a tier the same way', async () => {
    const source = ts.sys.readFile('src/rendering/post/classicPost.ts') ?? ''
    const turns = Number(/AO_TURNS = (\d+)/.exec(source)![1])
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
    for (const tier of QUALITY_TIERS) {
      const samples = postSettings(both, tier)?.ao?.samples
      if (samples) expect(gcd(samples, turns), tier).toBe(1)
    }
  })
})

describe('renderFrame', () => {
  const frame = () => {
    const gl = { render: vi.fn() }
    return { gl, args: [gl as unknown as THREE.WebGLRenderer, {} as THREE.Scene, {} as THREE.Camera] as const }
  }

  it('draws straight to the canvas until a pass takes over, and again once it leaves', () => {
    const { gl, args } = frame()
    renderFrame(...args)
    expect(gl.render).toHaveBeenCalledTimes(1)
    const pass = vi.fn()
    const leave = setFrameRenderer(pass)
    renderFrame(...args)
    expect(pass).toHaveBeenCalledWith(...args)
    expect(gl.render).toHaveBeenCalledTimes(1)
    leave()
    renderFrame(...args)
    expect(gl.render).toHaveBeenCalledTimes(2)
  })

  it('a pass that leaves late does not take its successor with it', () => {
    const { args } = frame()
    const [first, second] = [vi.fn(), vi.fn()]
    const leaveFirst = setFrameRenderer(first)
    const leaveSecond = setFrameRenderer(second)
    leaveFirst()
    renderFrame(...args)
    expect(second).toHaveBeenCalledTimes(1)
    leaveSecond()
  })
})
