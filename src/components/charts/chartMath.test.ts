import { describe, expect, it } from 'vitest'
import { keyTo, linePath, nearest, niceTop, spans } from './chartMath'

describe('chart arithmetic', () => {
  it('ends a scale on a round number no lower than the data', () => {
    expect([0.27, 0.3, 1, 1.01, 7, 9.2, 42, 1234].map((v) => niceTop([0, v, null]))).toEqual([0.3, 0.3, 1, 1.5, 8, 10, 50, 1500])
    expect(niceTop([1], [null, 3.5])).toBe(4)
    expect(niceTop([0, null], [])).toBe(1)
  })
  it('breaks a line where a value is missing', () => {
    expect(linePath([1, 2, null, 4], (i) => i, (v) => v)).toBe('M0.0 1.0L1.0 2.0M3.0 4.0')
    expect(linePath([null], (i) => i, (v) => v)).toBe('')
  })
  it('joins neighbours into one mark', () => {
    expect(spans([true, true, false, true, false])).toEqual([[0, 1], [3, 3]])
    expect(spans([])).toEqual([])
  })
  it('finds the nearest position, also outside the chart', () => {
    expect([-5, 11, 16, 99].map((x) => nearest([0, 10, 20, 50], x))).toEqual([0, 1, 2, 3])
  })
  it('moves by keys and stops at the ends', () => {
    expect([keyTo('ArrowLeft', 0, 5), keyTo('ArrowRight', 5, 5), keyTo('ArrowLeft', 3, 5), keyTo('Home', 3, 5), keyTo('End', 3, 5), keyTo('a', 3, 5)]).toEqual([0, 5, 2, 0, 5, null])
  })
})
