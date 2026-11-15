import { describe, expect, it } from 'vitest'
import { monthSwipeStep, releaseVelocity, swipeSettleDays } from './calendarSwipe'

describe('swipeSettleDays', () => {
  const col = 100

  it('slow drag lands on the nearest day', () => {
    expect(swipeSettleDays(-40, 0, col, 3)).toBe(0)
    expect(swipeSettleDays(-60, 0, col, 3)).toBe(1)
    expect(swipeSettleDays(-160, 0.1, col, 3)).toBe(2)
    expect(swipeSettleDays(140, -0.1, col, 7)).toBe(-1)
  })

  it('flick in the drag direction pages a full view', () => {
    expect(swipeSettleDays(-30, -0.8, col, 3)).toBe(3)
    expect(swipeSettleDays(30, 0.8, col, 7)).toBe(-7)
    expect(swipeSettleDays(-30, -0.8, col, 1)).toBe(1)
  })

  it('flick back against the drag stops at the next boundary that way', () => {
    expect(swipeSettleDays(-160, 0.8, col, 3)).toBe(1)
    expect(swipeSettleDays(-60, 0.8, col, 3)).toBe(0)
    expect(swipeSettleDays(160, -0.8, col, 3)).toBe(-1)
  })

  it('never moves more than a view', () => {
    expect(swipeSettleDays(-1000, 0, col, 3)).toBe(3)
  })

  it('no movement is zero, not negative zero', () => {
    expect(Object.is(swipeSettleDays(10, 0, col, 3), 0)).toBe(true)
  })
})

describe('releaseVelocity', () => {
  it('measures only the last stretch', () => {
    const samples = [
      { t: 0, x: 0 },
      { t: 500, x: 10 },
      { t: 540, x: 30 },
      { t: 580, x: 50 },
    ]
    expect(releaseVelocity(samples)).toBeCloseTo(40 / 80)
  })

  it('is zero without two samples', () => {
    expect(releaseVelocity([{ t: 0, x: 5 }])).toBe(0)
  })
})

describe('monthSwipeStep', () => {
  it('pages past a quarter of the width', () => {
    expect(monthSwipeStep(-100, 0, 360)).toBe(1)
    expect(monthSwipeStep(100, 0, 360)).toBe(-1)
    expect(monthSwipeStep(-80, 0, 360)).toBe(0)
  })

  it('a flick pages along the drag and cancels against it', () => {
    expect(monthSwipeStep(-30, -0.5, 360)).toBe(1)
    expect(monthSwipeStep(-200, 0.5, 360)).toBe(0)
  })
})
