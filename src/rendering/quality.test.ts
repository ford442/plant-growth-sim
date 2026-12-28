import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BED_DETAIL, HERO_DETAIL } from '../modes/plant/drawing/PlantLayers'
import { MAX_DROPS, useQualityStore } from '../stores/qualityStore'
import { DOWNGRADE_AFTER, UPGRADE_AFTER } from './lod/adaptiveLod'
import { QUALITY, QUALITY_TIERS, qualityDetail, qualityFromSearch } from './quality'
import { SETTLE_MS, useRenderDemand, wake, wakeOnChange } from './renderDemand'

describe('quality tiers', () => {
  it('each tier draws no more than the one above it', () => {
    for (let i = 1; i < QUALITY_TIERS.length; i++) {
      const lower = QUALITY[QUALITY_TIERS[i - 1]!]
      const upper = QUALITY[QUALITY_TIERS[i]!]
      for (const key of ['maxDpr', 'shadowMapSize', 'branchSides', 'leafRows'] as const) {
        expect(lower[key]).toBeLessThanOrEqual(upper[key])
      }
    }
  })

  it('keeps a view its own detail at high, and reduces it below that', () => {
    expect(qualityDetail(HERO_DETAIL, 'high')).toBe(HERO_DETAIL)
    for (const detail of [HERO_DETAIL, BED_DETAIL]) {
      const low = qualityDetail(detail, 'low')
      expect(low.branchSides).toBeGreaterThanOrEqual(4)
      expect(low.branchSides).toBeLessThan(detail.branchSides)
      expect(low.leafRows).toBeGreaterThanOrEqual(2)
      expect(low.leafRows).toBeLessThan(detail.leafRows)
      // memoised: the meshes are rebuilt only when the tier changes
      expect(qualityDetail(detail, 'low')).toBe(low)
    }
  })

  it('reads ?quality= and ignores anything else', () => {
    expect(qualityFromSearch('?quality=medium')).toBe('medium')
    expect(qualityFromSearch('?quality=ultra')).toBeNull()
    expect(qualityFromSearch('')).toBeNull()
  })
})

describe('quality governor', () => {
  beforeEach(() => useQualityStore.setState({ quality: 'high', auto: true, lowSeconds: 0, highSeconds: 0, drops: {} }))

  const feed = (fps: number, samples: number) => {
    for (let i = 0; i < samples; i++) useQualityStore.getState().sample(fps)
    return useQualityStore.getState().quality
  }

  it('steps down after sustained slowness, as far as low', () => {
    expect(feed(20, DOWNGRADE_AFTER - 1)).toBe('high')
    expect(feed(20, 1)).toBe('medium')
    expect(feed(20, DOWNGRADE_AFTER)).toBe('low')
    expect(feed(20, 20)).toBe('low')
  })

  it('steps back up on a 60 fps display', () => {
    feed(20, DOWNGRADE_AFTER)
    expect(feed(60, UPGRADE_AFTER)).toBe('high')
  })

  it('stops going back to a tier it keeps having to give up', () => {
    for (let i = 0; i < MAX_DROPS; i++) {
      feed(20, DOWNGRADE_AFTER)
      feed(60, UPGRADE_AFTER)
    }
    expect(useQualityStore.getState().quality).toBe('medium')
    expect(feed(60, 20)).toBe('medium')
  })

  it('does not move a pinned tier', () => {
    useQualityStore.setState({ auto: false })
    expect(feed(5, 20)).toBe('high')
  })
})

describe('render demand', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    wake()
  })
  afterEach(() => {
    vi.runAllTimers()
    vi.useRealTimers()
  })
  const awake = () => useRenderDemand.getState().awake

  it('sleeps once nothing has happened for the settle time', () => {
    vi.advanceTimersByTime(SETTLE_MS - 1)
    expect(awake()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(awake()).toBe(false)
  })

  it('counts the settle time from the last wake, not the first', () => {
    vi.advanceTimersByTime(SETTLE_MS - 100)
    wake()
    vi.advanceTimersByTime(SETTLE_MS - 1)
    expect(awake()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(awake()).toBe(false)
  })

  it('wakes on a watched store, until unsubscribed', () => {
    let listener = () => {}
    const off = wakeOnChange({
      subscribe: (l) => {
        listener = l
        return () => void (listener = () => {})
      },
    })
    vi.advanceTimersByTime(SETTLE_MS)
    listener()
    expect(awake()).toBe(true)
    off()
    vi.advanceTimersByTime(SETTLE_MS)
    listener()
    expect(awake()).toBe(false)
  })
})
