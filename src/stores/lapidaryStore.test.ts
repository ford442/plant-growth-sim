import { beforeEach, describe, expect, it } from 'vitest'
import type { GemstoneId } from '../simulation/GemstonePresets'
import { CUT_DESIGNS, type CutId } from '../simulation/lapidary/cuts'
import { tickSimulations } from './clockDriver'
import { useGemStore } from './gemStore'
import { useLapidaryStore } from './lapidaryStore'
import { useModeStore } from './modeStore'
import { useTimeStore } from './timeStore'

const bench = () => useLapidaryStore.getState()
const initial = useLapidaryStore.getInitialState()

function grow(gem: GemstoneId, seconds = 10) {
  useGemStore.getState().setGemstone(gem)
  for (let t = 0; t < seconds; t += 0.1) useGemStore.getState().tick(0.1)
}

beforeEach(() => {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(3)
  useModeStore.setState({ mode: 'gem' })
  useLapidaryStore.setState(initial, true)
})

describe('lapidaryStore', () => {
  it.each<GemstoneId>(['diamond', 'ruby', 'emerald'])('a grown %s can be cut in every design, each with a yield and a grade', (gem) => {
    grow(gem)
    for (const cut of Object.keys(CUT_DESIGNS) as CutId[]) {
      bench().setCut(cut)
      bench().measure()
      const { stone, quality, params, plan } = bench()
      expect(stone).toMatchObject({ gemstone: gem, cut })
      expect(params).toBe(CUT_DESIGNS[cut].defaults)
      expect(plan).not.toBeNull()
      expect(stone!.fit.yield).toBeGreaterThan(0.05)
      expect(stone!.grade.carats).toBeGreaterThan(0.01)
      expect(quality!.grade).toBe(CUT_DESIGNS[cut].style === 'cabochon' ? null : 'Excellent')
    }
  })

  it('yield and grade follow the orientation at once; the light trace, which does not depend on it, stays', () => {
    grow('emerald')
    bench().setCut('emerald')
    bench().measure()
    const before = bench()
    before.setOrientation({ tilt: before.orientation.tilt > 45 ? 20 : 70 })
    expect(bench().stone!.fit.yield).toBeLessThan(before.stone!.fit.yield)
    expect(bench().stone!.grade).not.toEqual(before.stone!.grade)
    expect(bench().quality).toBe(before.quality)
    expect(bench().plan).toBeNull()
    bench().orientBest()
    expect(bench().stone!.fit).toEqual(before.stone!.fit)
    expect(bench().plan).toBe(before.plan)
  })

  it('new proportions drop the old light trace until it is measured again', () => {
    grow('diamond')
    bench().setCut('roundBrilliant')
    bench().measure()
    bench().setParams({ pavilionAngle: 52 })
    expect(bench().quality).toBeNull()
    bench().measure()
    expect(bench().quality!.ratio).toBeLessThan(0.95)
  })

  it('an orientation chosen by hand survives a new design and a growing crystal, but not another gemstone', () => {
    grow('ruby')
    bench().setCut('oval')
    bench().setOrientation({ tilt: 33, azimuth: 10, spin: 5 })
    bench().setCut('cushion')
    expect(bench().orientation).toEqual({ tilt: 33, azimuth: 10, spin: 5 })
    const small = bench().stone!.grade.carats
    for (let i = 0; i < 40; i++) useGemStore.getState().tick(0.1)
    bench().refit()
    expect(bench().orientation).toEqual({ tilt: 33, azimuth: 10, spin: 5 })
    expect(bench().stone!.grade.carats).toBeGreaterThan(small)
    grow('diamond')
    bench().refit()
    expect(bench().stone!.gemstone).toBe('diamond')
    expect(bench().plan).not.toBeNull()
  })

  it('never ticks: the clock runs, the crystal grows, the bench does not move until it is asked', () => {
    grow('ruby', 2)
    bench().refit()
    const { stone } = bench()
    for (let i = 0; i < 20; i++) tickSimulations(0.1)
    expect(bench().stone).toBe(stone)
    bench().refit()
    expect(bench().stone).not.toBe(stone)
  })
})
