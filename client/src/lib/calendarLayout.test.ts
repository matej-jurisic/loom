import { describe, expect, it } from 'vitest'
import type { Occurrence } from './types'
import { linearScale } from './timeScale'
import {
  DUE_PIN_PX,
  MIN_EVENT_PX,
  dragStartFor,
  dueRowRef,
  isDueOccurrence,
  isEODDue,
  layoutDay,
  occurrenceColor,
  occursOnDay,
  packColumns,
  snapToGrid,
  snapToGridDue,
} from './calendarLayout'

const day = new Date(2026, 6, 7)

function at(h: number, m = 0, base = day): string {
  const d = new Date(base)
  d.setHours(h, m, 0, 0)
  return d.toISOString()
}

function occ(id: string, startAt: string | null, endAt: string | null): Occurrence {
  return { id, startAt, endAt } as Occurrence
}

describe('packColumns', () => {
  it('puts disjoint spans in one column each', () => {
    const cols = packColumns([{ s: 0, end: 60 }, { s: 60, end: 120 }])

    expect(cols).toEqual([{ col: 0, totalCols: 1 }, { col: 0, totalCols: 1 }])
  })

  it('places overlapping spans side by side', () => {
    const cols = packColumns([{ s: 0, end: 90 }, { s: 30, end: 120 }])

    expect(cols).toEqual([{ col: 0, totalCols: 2 }, { col: 1, totalCols: 2 }])
  })

  it('shares one divisor across a cluster whose columns were recycled', () => {
    const cols = packColumns([
      { s: 0, end: 100 },
      { s: 10, end: 50 },
      { s: 60, end: 120 },
    ])

    expect(cols.map((c) => c.totalCols)).toEqual([2, 2, 2])
    expect(cols[2].col).toBe(1)
  })

  it('starts a fresh cluster after a gap', () => {
    const cols = packColumns([{ s: 0, end: 60 }, { s: 10, end: 50 }, { s: 200, end: 260 }])

    expect(cols.map((c) => c.totalCols)).toEqual([2, 2, 1])
  })
})

describe('layoutDay', () => {
  const scale = linearScale(64)

  it('positions an event by its start and duration', () => {
    const { events } = layoutDay([occ('a', at(10), at(12))], day, scale)

    expect(events).toHaveLength(1)
    expect(events[0].topPx).toBe(10 * 64)
    expect(events[0].heightPx).toBe(2 * 64)
    expect(events[0].trueEndPx).toBe(12 * 64)
  })

  it('inflates a short event to the minimum height but keeps its true end', () => {
    const { events } = layoutDay([occ('a', at(10), at(10, 15))], day, scale)

    expect(events[0].heightPx).toBe(Math.max(MIN_EVENT_PX, 0.25 * 64))
    expect(events[0].trueEndPx).toBe(10 * 64 + 0.25 * 64)
  })

  it('sits a due pin pill on top of its moment with a fixed height', () => {
    const { events } = layoutDay([occ('a', at(9), null)], day, scale)

    expect(events[0].topPx).toBe(9 * 64 - DUE_PIN_PX)
    expect(events[0].heightPx).toBe(DUE_PIN_PX)
    expect(events[0].pillBelow).toBeUndefined()
  })

  it('hangs a due pin pill below its line when there is no room above', () => {
    const { events } = layoutDay([occ('a', at(0), null)], day, scale)

    expect(events[0].topPx).toBe(0)
    expect(events[0].pillBelow).toBe(true)
  })

  it('leaves a block overlapping a due pin at full width', () => {
    const { events } = layoutDay([occ('a', at(9), at(11)), occ('b', at(10), null)], day, scale)
    const block = events.find((l) => l.event.id === 'a')!

    expect(block.totalCols).toBe(1)
  })

  it('packs only due pins whose pills collide', () => {
    const { events } = layoutDay([occ('a', at(10), null), occ('b', at(10), null), occ('c', at(12), null)], day, scale)
    const cols = Object.fromEntries(events.map((l) => [l.event.id, l.totalCols]))

    expect(cols).toEqual({ a: 2, b: 2, c: 1 })
  })

  it('gives skipped blocks no width and draws them first', () => {
    const skip = { ...occ('s', at(10), at(11)), status: 'skipped' } as Occurrence
    const { events } = layoutDay([occ('a', at(10), at(11)), skip], day, scale)
    const block = events.find((l) => l.event.id === 'a')!

    expect(events[0].event.id).toBe('s')
    expect(events[0].totalCols).toBe(1)
    expect(block.totalCols).toBe(1)
    expect(block.insetRight).toBe(true)
  })

  it('insets only the last column of live blocks over a skipped one', () => {
    const skip = { ...occ('s', at(10), at(11)), status: 'skipped' } as Occurrence
    const { events } = layoutDay([occ('a', at(10), at(11)), occ('b', at(10), at(11)), occ('c', at(12), at(13)), skip], day, scale)
    const inset = Object.fromEntries(events.map((l) => [l.event.id, !!l.insetRight]))

    expect(inset).toEqual({ s: false, a: false, b: true, c: false })
  })

  it('clips an event that crosses midnight to the day', () => {
    const next = new Date(day)
    next.setDate(next.getDate() + 1)
    const { events } = layoutDay([occ('a', at(23), at(1, 0, next))], day, scale)

    expect(events[0].topPx).toBe(23 * 64)
    expect(events[0].trueEndPx).toBe(24 * 64)
  })

  it('skips occurrences without a start', () => {
    expect(layoutDay([occ('a', null, at(10))], day, scale).events).toHaveLength(0)
  })
})

describe('due helpers', () => {
  it('treats start-without-end as a due pin', () => {
    expect(isDueOccurrence(occ('a', at(9), null))).toBe(true)
    expect(isDueOccurrence(occ('a', at(9), at(10)))).toBe(false)
    expect(isDueOccurrence(occ('a', null, at(10)))).toBe(false)
  })

  it('flags end-of-day pins from 23:30', () => {
    expect(isEODDue(occ('a', at(23, 30), null))).toBe(true)
    expect(isEODDue(occ('a', at(23, 29), null))).toBe(false)
    expect(isEODDue(occ('a', at(23, 45), at(23, 55)))).toBe(false)
  })

  it('references the start, then the end, else nothing', () => {
    expect(dueRowRef(occ('a', at(9), at(10)))).toBe(at(9))
    expect(dueRowRef(occ('a', null, at(10)))).toBe(at(10))
    expect(dueRowRef(occ('a', null, null))).toBeNull()
  })
})

describe('snapToGrid', () => {
  const scale = linearScale(60)

  it('snaps to the nearest quarter hour', () => {
    expect(snapToGrid(day, 7 * 60 + 8, scale)).toEqual(new Date(2026, 6, 7, 7, 15))
    expect(snapToGrid(day, 7 * 60 + 7, scale)).toEqual(new Date(2026, 6, 7, 7, 0))
  })

  it('rolls the hour over when the minutes round up to 60', () => {
    expect(snapToGrid(day, 9 * 60 + 53, scale)).toEqual(new Date(2026, 6, 7, 10, 0))
  })

  it('wraps to the next midnight past 23:52', () => {
    expect(snapToGrid(day, 23 * 60 + 55, scale)).toEqual(new Date(2026, 6, 8, 0, 0))
  })
})

describe('snapToGridDue', () => {
  const scale = linearScale(60)

  it('snaps to end of day instead of wrapping', () => {
    expect(snapToGridDue(day, 23 * 60 + 55, scale)).toEqual(new Date(2026, 6, 7, 23, 59))
  })

  it('snaps like the plain grid otherwise', () => {
    expect(snapToGridDue(day, 7 * 60 + 8, scale)).toEqual(new Date(2026, 6, 7, 7, 15))
  })
})

describe('dragStartFor', () => {
  const scale = linearScale(60)

  it('holds a block inside the day by its end', () => {
    const start = dragStartFor(day, 23 * 60, scale, 2 * 3600000)

    expect(start).toEqual(new Date(2026, 6, 7, 22, 0))
  })

  it('leaves a block that already fits where it snapped', () => {
    expect(dragStartFor(day, 10 * 60, scale, 3600000)).toEqual(new Date(2026, 6, 7, 10, 0))
  })
})

describe('occursOnDay', () => {
  const start = new Date(2026, 6, 7).getTime()
  const end = new Date(2026, 6, 8).getTime()

  it('shows a span that overlaps the day', () => {
    expect(occursOnDay(occ('a', at(10), at(11)), start, end)).toBe(true)
  })

  it('hides a span on another day', () => {
    const other = new Date(2026, 6, 9)
    expect(occursOnDay(occ('a', at(10, 0, other), at(11, 0, other)), start, end)).toBe(false)
  })

  it('shows a due pin only on the day its start falls in', () => {
    const other = new Date(2026, 6, 8)
    expect(occursOnDay(occ('a', at(10), null), start, end)).toBe(true)
    expect(occursOnDay(occ('a', at(10, 0, other), null), start, end)).toBe(false)
  })

  it('keeps end-of-day pins out of the grid', () => {
    expect(occursOnDay(occ('a', at(23, 45), null), start, end)).toBe(false)
  })

  it('hides occurrences without a start', () => {
    expect(occursOnDay(occ('a', null, at(10)), start, end)).toBe(false)
  })
})

describe('occurrenceColor', () => {
  const category = { id: 'c', name: 'College', color: '#111111', icon: null }
  const goal = (id: string, color: string | null) => ({ id, title: id, status: 'active' as const, kind: 'track' as const, color, icon: null })
  const withGoals = (goals: ReturnType<typeof goal>[], cat: typeof category | null = category) =>
    ({ activity: { category: cat, goals } }) as unknown as Occurrence

  it('uses the category when colouring by category', () => {
    expect(occurrenceColor(withGoals([goal('a', '#aaaaaa')]), 'category')).toBe('#111111')
  })

  it('uses the one goal colour when colouring by goal', () => {
    expect(occurrenceColor(withGoals([goal('a', '#aaaaaa'), goal('b', null)]), 'goal')).toBe('#aaaaaa')
  })

  it('treats goals sharing a colour as one', () => {
    expect(occurrenceColor(withGoals([goal('a', '#aaaaaa'), goal('b', '#aaaaaa')]), 'goal')).toBe('#aaaaaa')
  })

  it('falls back to the category when goal colours disagree', () => {
    expect(occurrenceColor(withGoals([goal('a', '#aaaaaa'), goal('b', '#bbbbbb')]), 'goal')).toBe('#111111')
  })

  it('falls back to the category when no goal has a colour', () => {
    expect(occurrenceColor(withGoals([goal('a', null)]), 'goal')).toBe('#111111')
  })

  it('is null with neither a goal colour nor a category', () => {
    expect(occurrenceColor(withGoals([], null), 'goal')).toBeNull()
  })
})
