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
  const deadline = (stage: { dueDate: string; planLeadDays?: number | null; isDone?: boolean } | null, lead = 7) =>
    ({
      id: 'd',
      planLeadDays: lead,
      activity: { planLeadDays: null },
      startAt: null,
      endAt: new Date(2027, 0, 17, 12).toISOString(),
      subtasks: stage ? [{ id: 's', isDone: false, planLeadDays: null, ...stage }] : [],
    }) as unknown as Occurrence
  const kinds = (o: Occurrence, viewed = today) => upcomingEntries([o], null, today, viewed).map((e) => e.kind)

  it('shows a stage as its own row ahead of a deadline still outside its lead time', () => {
    expect(kinds(deadline({ dueDate: '2026-12-20' }, 7))).toEqual([])
    expect(kinds(deadline({ dueDate: '2026-12-12' }, 7))).toEqual(['stage'])
    expect(kinds(deadline({ dueDate: '2026-12-20', planLeadDays: 14 }, 7))).toEqual(['stage'])
  })

  it('shows both rows once the deadline is within its own lead, sorted by date', () => {
    expect(kinds(deadline({ dueDate: '2026-12-12' }, 60))).toEqual(['stage', 'occurrence'])
  })

  it('skips ticked stages, missed ones and one on the viewed day', () => {
    expect(kinds(deadline({ dueDate: '2026-12-12', isDone: true }))).toEqual([])
    expect(kinds(deadline({ dueDate: '2026-12-01' }))).toEqual([])
    expect(kinds(deadline({ dueDate: '2026-12-12' }), new Date(2026, 11, 12))).toEqual([])
  })
})
