import { describe, expect, it } from 'vitest'
import { hasPassed, isAhead, isLapsed } from './hidePast'
import type { Occurrence } from './types'

const at = (day: number, h = 0, m = 0) => new Date(2026, 3, day, h, m).toISOString()
const today = new Date(2026, 3, 15).getTime()
const now = new Date(2026, 3, 15, 12).getTime()

function occ(startAt: string | null, endAt: string | null, extra: Partial<Occurrence> = {}, showAsOverdue = true): Occurrence {
  return { status: 'pending', isAllDay: false, startAt, endAt, activity: { showAsOverdue }, ...extra } as Occurrence
}

describe('hasPassed', () => {
  it('goes by the end, else the start', () => {
    expect(hasPassed(occ(at(15, 9), at(15, 10)), now, today)).toBe(true)
    expect(hasPassed(occ(at(15, 11), at(15, 13)), now, today)).toBe(false)
    expect(hasPassed(occ(at(14, 23), at(15, 13)), now, today)).toBe(false)
    expect(hasPassed(occ(at(15, 11), null), now, today)).toBe(true)
    expect(hasPassed(occ(null, at(15, 11)), now, today)).toBe(true)
  })

  it('keeps an all-day one through its last day', () => {
    expect(hasPassed(occ(at(15), null, { isAllDay: true }), now, today)).toBe(false)
    expect(hasPassed(occ(at(14), null, { isAllDay: true }), now, today)).toBe(true)
    expect(hasPassed(occ(at(13), at(16), { isAllDay: true }), now, today)).toBe(false)
    expect(hasPassed(occ(at(13), at(15), { isAllDay: true }), now, today)).toBe(true)
  })

  it('keeps yesterday all-day until the day boundary rolls over', () => {
    expect(hasPassed(occ(at(14), null, { isAllDay: true }), new Date(2026, 3, 15, 1).getTime(), new Date(2026, 3, 14).getTime())).toBe(false)
  })

  it('never passes without a date', () => {
    expect(hasPassed(occ(null, null), now, today)).toBe(false)
  })
})

describe('isAhead and isLapsed', () => {
  it('drops finished ones from both', () => {
    const done = occ(at(15, 14), null, { status: 'done' })
    expect(isAhead(done, now, today)).toBe(false)
    expect(isLapsed(done, now, today)).toBe(false)
  })

  it('lapses only what the activity shows as unfinished', () => {
    expect(isLapsed(occ(at(14, 9), null), now, today)).toBe(true)
    expect(isLapsed(occ(at(14, 9), null, {}, false), now, today)).toBe(false)
    expect(isAhead(occ(at(16, 9), null), now, today)).toBe(true)
  })
})
