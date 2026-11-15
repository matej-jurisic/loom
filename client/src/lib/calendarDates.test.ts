import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addMonths, eodMs, inDateRange, monthGridDays, sod, wallMinute } from './calendarDates'

describe('wallMinute on DST switch days', () => {
  let tz: string | undefined
  beforeAll(() => {
    tz = process.env.TZ
    process.env.TZ = 'Europe/Zagreb'
  })
  afterAll(() => {
    process.env.TZ = tz
  })

  it('fall back: a 25-hour day still maps 10:00 to minute 600', () => {
    const ds = sod(new Date(2026, 9, 25, 12)).getTime()
    expect(wallMinute(new Date(2026, 9, 25, 10).getTime(), ds)).toBe(600)
    expect(wallMinute(eodMs(ds), ds)).toBe(1440)
    expect(eodMs(ds) - ds).toBe(25 * 3600000)
  })

  it('spring forward: a 23-hour day still maps 10:00 to minute 600', () => {
    const ds = sod(new Date(2026, 2, 29, 12)).getTime()
    expect(wallMinute(new Date(2026, 2, 29, 10).getTime(), ds)).toBe(600)
    expect(wallMinute(eodMs(ds), ds)).toBe(1440)
  })

  it('ordinary day: wall minutes equal elapsed minutes', () => {
    const ds = sod(new Date(2026, 9, 27, 12)).getTime()
    expect(wallMinute(new Date(2026, 9, 27, 14, 30).getTime(), ds)).toBe(870)
  })
})

describe('inDateRange', () => {
  const from = Date.parse('2026-11-02T00:00:00Z')
  const to = Date.parse('2026-11-05T00:00:00Z')

  it('keeps spans that overlap and drops ones that only touch', () => {
    expect(inDateRange({ startAt: '2026-11-01T22:00:00Z', endAt: '2026-11-02T01:00:00Z' }, from, to)).toBe(true)
    expect(inDateRange({ startAt: '2026-11-01T22:00:00Z', endAt: '2026-11-02T00:00:00Z' }, from, to)).toBe(false)
    expect(inDateRange({ startAt: '2026-11-05T00:00:00Z', endAt: '2026-11-05T01:00:00Z' }, from, to)).toBe(false)
  })

  it('keeps a point in time inside the half-open range', () => {
    expect(inDateRange({ startAt: '2026-11-02T00:00:00Z', endAt: null }, from, to)).toBe(true)
    expect(inDateRange({ startAt: '2026-11-05T00:00:00Z', endAt: null }, from, to)).toBe(false)
  })

  it('drops undated occurrences', () => {
    expect(inDateRange({ startAt: null, endAt: null }, from, to)).toBe(false)
  })
})

describe('monthGridDays', () => {
  it('covers the month in whole Monday-first weeks', () => {
    const cells = monthGridDays(new Date(2026, 10, 15))
    expect(cells[0]).toEqual(new Date(2026, 9, 26))
    expect(cells[cells.length - 1]).toEqual(new Date(2026, 11, 6))
    expect(cells.length).toBe(42)
  })

  it('needs only four weeks for a February starting on Monday', () => {
    const cells = monthGridDays(new Date(2027, 1, 10))
    expect(cells.length).toBe(28)
    expect(cells[0]).toEqual(new Date(2027, 1, 1))
  })

  it('addMonths lands on the first, past short months', () => {
    expect(addMonths(new Date(2026, 0, 31), 1)).toEqual(new Date(2026, 1, 1))
    expect(addMonths(new Date(2026, 0, 31), -1)).toEqual(new Date(2025, 11, 1))
  })
})
