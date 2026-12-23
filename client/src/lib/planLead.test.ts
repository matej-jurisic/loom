import { describe, expect, it } from 'vitest'
import { effectivePlanLeadDays, parsePlanLeadDays, upcomingEntries } from './planLead'
import type { Occurrence } from './types'

// A deadline is end-only; anything else here is a timed session.
const occ = (own: number | null, activity: number | null, due = true) =>
  ({
    planLeadDays: own,
    activity: { planLeadDays: activity },
    startAt: due ? null : '2026-12-10T10:00:00Z',
    endAt: due ? '2026-12-10T12:00:00Z' : '2026-12-10T11:00:00Z',
  }) as unknown as Occurrence

describe('parsePlanLeadDays', () => {
  it('reads empty as inherit and rejects out-of-range or non-numeric input', () => {
    expect(parsePlanLeadDays('  ')).toBeNull()
    expect(parsePlanLeadDays('0')).toBe(0)
    expect(parsePlanLeadDays('365')).toBe(365)
    expect(parsePlanLeadDays('366')).toBeUndefined()
    expect(parsePlanLeadDays('-1')).toBeUndefined()
    expect(parsePlanLeadDays('2.5')).toBeUndefined()
  })
})

describe('effectivePlanLeadDays', () => {
  it('prefers the occurrence, then the activity, then the setting', () => {
    expect(effectivePlanLeadDays(occ(3, 30), 14)).toBe(3)
    expect(effectivePlanLeadDays(occ(0, 30), 14)).toBe(0)
    expect(effectivePlanLeadDays(occ(null, 30), 14)).toBe(30)
    expect(effectivePlanLeadDays(occ(null, null), 14)).toBe(14)
    expect(effectivePlanLeadDays(occ(null, null), null)).toBeNull()
  })

  it('gives a non-deadline no default: unset means off', () => {
    expect(effectivePlanLeadDays(occ(2, null, false), 14)).toBe(2)
    expect(effectivePlanLeadDays(occ(null, 5, false), 14)).toBe(5)
    expect(effectivePlanLeadDays(occ(null, null, false), 14)).toBe('off')
    expect(effectivePlanLeadDays(occ(null, null, false), null)).toBe('off')
  })
})

describe('upcomingEntries', () => {
  const today = new Date(2026, 11, 8)
  // An end-only deadline 40 days out (17 Jan 2027), with a lead of 7 and one stage.
  const deadline = (stage: { dueDate: string; planLeadDays?: number | null; isDone?: boolean; isMissed?: boolean } | null, lead = 7) =>
    ({
      id: 'd',
      planLeadDays: lead,
      activity: { planLeadDays: null },
      startAt: null,
      endAt: new Date(2027, 0, 17, 12).toISOString(),
      subtasks: stage ? [{ id: 's', isDone: false, planLeadDays: null, ...stage }] : [],
    }) as unknown as Occurrence
  const steps = (o: Occurrence, viewed = today) => upcomingEntries([o], null, today, viewed).map((e) => e.step?.dueDate ?? null)

  it('brings the deadline in with a stage that is within its lead time', () => {
    expect(steps(deadline({ dueDate: '2026-12-20' }, 7))).toEqual([])
    expect(steps(deadline({ dueDate: '2026-12-12' }, 7))).toEqual(['2026-12-12'])
    expect(steps(deadline({ dueDate: '2026-12-20', planLeadDays: 14 }, 7))).toEqual(['2026-12-20'])
  })

  it('lists one row, with the step even when the deadline is in on its own', () => {
    expect(steps(deadline({ dueDate: '2026-12-30' }, 60))).toEqual(['2026-12-30'])
  })

  it('lists a missed stage first and brings the row in, unless the past is hidden', () => {
    const missed = deadline({ dueDate: '2026-12-01', isMissed: true })
    expect(steps(missed)).toEqual(['2026-12-01'])
    expect(upcomingEntries([missed], null, today, today, true)).toEqual([])
  })

  it('skips ticked stages', () => {
    expect(steps(deadline({ dueDate: '2026-12-12', isDone: true }))).toEqual([])
  })

  it('leaves a stage on the viewed day to the Stages section, keeping the row', () => {
    expect(steps(deadline({ dueDate: '2026-12-12' }), new Date(2026, 11, 12))).toEqual([null])
  })
})
