import { describe, expect, it } from 'vitest'
import { nextRepeatDate, parseRepeatEvery, repeatLabel } from './repeat'

describe('repeatLabel', () => {
  it('uses the singular for one', () => {
    expect(repeatLabel(1, 'day')).toBe('1 day')
    expect(repeatLabel(7, 'day')).toBe('7 days')
    expect(repeatLabel(1, 'year')).toBe('1 year')
  })
})

describe('nextRepeatDate', () => {
  const today = new Date(2026, 9, 7, 15, 30)
  const day = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()]

  it('counts from today when the occurrence has no date', () => {
    expect(day(nextRepeatDate(null, 7, 'day', today))).toEqual([2026, 10, 14])
  })

  it('steps from the occurrence date to the first day after today', () => {
    expect(day(nextRepeatDate(new Date(2026, 8, 27, 9), 7, 'day', today))).toEqual([2026, 10, 11])
    expect(day(nextRepeatDate(new Date(2026, 8, 30, 9), 7, 'day', today))).toEqual([2026, 10, 14])
    expect(day(nextRepeatDate(new Date(2026, 9, 6, 23), 7, 'day', today))).toEqual([2026, 10, 13])
    expect(day(nextRepeatDate(new Date(2026, 9, 7, 8), 7, 'day', today))).toEqual([2026, 10, 14])
  })

  it('steps months from the occurrence day, clamping short months', () => {
    expect(day(nextRepeatDate(new Date(2027, 0, 31), 1, 'month', new Date(2027, 1, 1)))).toEqual([2027, 2, 28])
    expect(day(nextRepeatDate(new Date(2027, 0, 31), 1, 'month', new Date(2027, 2, 1)))).toEqual([2027, 3, 31])
  })

  it('keeps a yearly date across leap years', () => {
    expect(day(nextRepeatDate(new Date(2027, 2, 10), 1, 'year', new Date(2027, 2, 10)))).toEqual([2028, 3, 10])
    expect(day(nextRepeatDate(new Date(2028, 1, 29), 1, 'year', new Date(2028, 2, 1)))).toEqual([2029, 2, 28])
  })

  it('takes one step from an occurrence that is still ahead', () => {
    expect(day(nextRepeatDate(new Date(2026, 9, 9, 9), 7, 'day', today))).toEqual([2026, 10, 16])
  })
})

describe('parseRepeatEvery', () => {
  it('reads an empty field as off', () => {
    expect(parseRepeatEvery('', 'day')).toBeNull()
    expect(parseRepeatEvery('   ', 'day')).toBeNull()
  })

  it('accepts whole days within the range', () => {
    expect(parseRepeatEvery('1', 'day')).toBe(1)
    expect(parseRepeatEvery(' 14 ', 'day')).toBe(14)
    expect(parseRepeatEvery('365', 'day')).toBe(365)
  })

  it('rejects anything else', () => {
    expect(parseRepeatEvery('0', 'day')).toBeUndefined()
    expect(parseRepeatEvery('366', 'day')).toBeUndefined()
    expect(parseRepeatEvery('1.5', 'day')).toBeUndefined()
    expect(parseRepeatEvery('-2', 'day')).toBeUndefined()
    expect(parseRepeatEvery('weekly', 'day')).toBeUndefined()
  })
})

describe('parseRepeatEvery per unit', () => {
  it('caps by unit', () => {
    expect(parseRepeatEvery('24', 'month')).toBe(24)
    expect(parseRepeatEvery('25', 'month')).toBeUndefined()
    expect(parseRepeatEvery('11', 'year')).toBeUndefined()
  })
})
