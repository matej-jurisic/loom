import { describe, expect, it } from 'vitest'
import { sessionGap, tracksSessions } from './sessions'
import { upcomingEntries } from './planLead'
import type { Occurrence } from './types'

const today = new Date(2026, 11, 8)

const deadline = (over: Record<string, unknown> = {}, activity: Record<string, unknown> = {}) =>
  ({
    status: 'pending',
    startAt: new Date(2026, 11, 18, 12).toISOString(),
    endAt: null,
    isAllDay: false,
    isPlanned: false,
    deadlineOccurrenceId: null,
    linkedDoneCount: 0,
    linkedAheadCount: 0,
    nextLinkedAt: null,
    planLeadDays: null,
    subtasks: [],
    activity: { planLeadDays: null, noSessionsNeeded: false, ...activity },
    ...over,
  }) as unknown as Occurrence

describe('tracksSessions', () => {
  it('leaves out sessions, flexible day tasks, spans and opted-out deadlines', () => {
    expect(tracksSessions(deadline())).toBe(true)
    expect(tracksSessions(deadline({ deadlineOccurrenceId: 'x' }))).toBe(false)
    expect(tracksSessions(deadline({ isPlanned: true, isAllDay: true }))).toBe(false)
    expect(tracksSessions(deadline({ endAt: new Date(2026, 11, 18, 13).toISOString() }))).toBe(false)
    expect(tracksSessions(deadline({}, { noSessionsNeeded: true }))).toBe(false)
  })
})

describe('sessionGap', () => {
  it('grows as the deadline nears', () => {
    expect([8, 7, 4, 3, 0].map((d) => sessionGap(deadline(), d))).toEqual(['quiet', 'warn', 'warn', 'urgent', 'urgent'])
  })

  it('is closed by a done or dated session, not by an undated one', () => {
    expect(sessionGap(deadline({ linkedDoneCount: 1 }), 2)).toBeNull()
    expect(sessionGap(deadline({ linkedAheadCount: 1, nextLinkedAt: '2026-12-10T10:00:00Z' }), 2)).toBeNull()
    expect(sessionGap(deadline({ linkedAheadCount: 1 }), 2)).toBe('urgent')
  })
})

describe('upcomingEntries with a session gap', () => {
  const count = (o: Occurrence) => upcomingEntries([o], 3, today, today).length

  it('shows an uncovered deadline two weeks out despite a shorter setting', () => {
    expect(count(deadline())).toBe(1)
    expect(count(deadline({ linkedDoneCount: 1 }))).toBe(0)
    expect(count(deadline({ startAt: new Date(2026, 11, 23, 12).toISOString() }))).toBe(0)
  })

  it('respects a lead time set on the occurrence or its activity', () => {
    expect(count(deadline({ planLeadDays: 3 }))).toBe(0)
    expect(count(deadline({}, { planLeadDays: 3 }))).toBe(0)
  })
})
