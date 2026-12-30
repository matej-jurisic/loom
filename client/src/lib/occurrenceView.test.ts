import { describe, expect, it } from 'vitest'
import type { Activity, Occurrence } from './types'
import { shortDate } from './dates'
import {
  NONE_BUCKET,
  NONE_FILTER,
  applyReorder,
  classify,
  deadlineTargets,
  filterOccurrences,
  formatOccurrenceDate,
  groupOccurrences,
  hasRelated,
  isNarrowed,
  listBody,
  listFilters,
  listLook,
  parseSort,
  relatedSections,
  sameView,
  splitPicks,
  togglePick,
  viewFromList,
  type OccurrenceFilters,
  type OccurrenceSort,
  type OccurrenceView,
} from './occurrenceView'

const now = new Date(2026, 9, 7, 12, 0)

function activity(over: Partial<Activity> = {}): Activity {
  return {
    id: 'a1',
    userId: 'u',
    title: 'CS101 Lecture',
    categoryId: null,
    kind: 'activity',
    createdAt: '2026-01-01T00:00:00Z',
    category: null,
    goals: [],
    tags: [],
    subtasks: [],
    repeatEvery: null,
    repeatUnit: 'day',
    showAsOverdue: true,
    shortLabel: null,
    isArchived: false,
    recentOccurrenceCount: 0,
    ...over,
  }
}

let seq = 0
function occ(over: Partial<Occurrence> = {}, act: Partial<Activity> = {}): Occurrence {
  seq += 1
  const a = activity(act)
  const base: Occurrence = {
    id: `o${seq}`,
    userId: 'u',
    activityId: a.id,
    title: null,
    notes: null,
    effectiveTitle: `Item ${seq}`,
    startAt: null,
    endAt: null,
    status: 'pending',
    isAllDay: false,
    isPlanned: false,
    isNoDate: false,
    createdAt: '2026-01-01T00:00:00Z',
    isOverdue: false,
    isBehind: false,
    subtasks: [],
    goals: [],
    tags: [],
    activity: a,
    deadlineOccurrenceId: null,
    deadline: null,
    linkedDoneCount: 0,
    linkedDoneMinutes: 0,
    reminders: null,
    effectiveReminders: [],
    sortOrder: null,
    sourceOccurrenceId: null,
    source: null,
    followUpCount: 0,
    followUpDoneCount: 0,
    followUpDoneMinutes: 0,
    linkedCount: 0,
    ...over,
  }
  return base
}

const at = (d: number, h = 9) => new Date(2026, 9, d, h, 0).toISOString()

const none: OccurrenceFilters = { status: 'all', category: null, tag: null, goal: null, deadline: null, search: '' }

describe('classify', () => {
  it('puts finished occurrences in done whatever their date', () => {
    expect(classify(occ({ status: 'done', startAt: at(7) }), now)).toBe('done')
    expect(classify(occ({ status: 'skipped' }), now)).toBe('skipped')
  })

  it('lets planned beat overdue and floating beat nothing but planned', () => {
    expect(classify(occ({ isPlanned: true, isOverdue: true }), now)).toBe('planned')
    expect(classify(occ(), now)).toBe('floating')
    expect(classify(occ({ isNoDate: true }), now)).toBe('nodate')
    expect(classify(occ({ isNoDate: true, status: 'done' }), now)).toBe('done')
    expect(classify(occ({ isOverdue: true, startAt: at(1) }), now)).toBe('overdue')
  })

  it('splits dated pending ones at the end of today', () => {
    expect(classify(occ({ startAt: at(7, 20) }), now)).toBe('today')
    expect(classify(occ({ startAt: at(8, 0) }), now)).toBe('upcoming')
    expect(classify(occ({ startAt: at(3) }), now)).toBe('past')
  })
})

describe('formatOccurrenceDate', () => {
  it('uses a 24 hour clock and names today and tomorrow', () => {
    const o = occ({ startAt: at(7, 15), endAt: at(7, 16) })
    expect(formatOccurrenceDate(o, now)).toBe('Today, 15:00 - 16:00')
    expect(formatOccurrenceDate(occ({ startAt: at(8, 9) }), now)).toBe('Tomorrow, 09:00')
  })

  it('handles date-only, due-only and undated', () => {
    expect(formatOccurrenceDate(occ({ startAt: at(7), isAllDay: true }), now)).toBe('Today')
    expect(formatOccurrenceDate(occ({ endAt: at(7, 18) }), now)).toBe('Today, Due 18:00')
    expect(formatOccurrenceDate(occ(), now)).toBe('')
  })
})

describe('filterOccurrences', () => {
  const cs = { id: 't1', name: 'CS101' }
  const math = { id: 't2', name: 'Math' }
  const rows = [
    occ({ effectiveTitle: 'Lecture 1', tags: [cs] }, { tags: [cs] }),
    occ({ effectiveTitle: 'HW 1', status: 'done', tags: [cs] }, { id: 'a2', title: 'CS101 Homework', tags: [cs] }),
    occ({ effectiveTitle: 'Calc', tags: [math] }, { id: 'a3', title: 'Math Lecture', tags: [math] }),
    occ({ effectiveTitle: 'Run' }, { id: 'a4', title: 'Run' }),
  ]

  it('filters by status', () => {
    expect(filterOccurrences(rows, { ...none, status: 'open' })).toHaveLength(3)
    expect(filterOccurrences(rows, { ...none, status: 'done' })).toHaveLength(1)
    expect(filterOccurrences(rows, { ...none, status: 'skipped' })).toHaveLength(0)
  })

  it('combines tag and status', () => {
    const result = filterOccurrences(rows, { ...none, status: 'open', tag: 't1' })
    expect(result.map((o) => o.effectiveTitle)).toEqual(['Lecture 1'])
  })

  it('treats "none" as the absence of the attribute', () => {
    expect(filterOccurrences(rows, { ...none, tag: NONE_FILTER }).map((o) => o.effectiveTitle)).toEqual(['Run'])
    expect(filterOccurrences(rows, { ...none, category: NONE_FILTER })).toHaveLength(4)
  })

  it('matches any of several picks', () => {
    const titles = (tag: string) => filterOccurrences(rows, { ...none, tag }).map((o) => o.effectiveTitle)
    expect(titles('t1,t2')).toEqual(['Lecture 1', 'HW 1', 'Calc'])
    expect(titles(`${NONE_FILTER},t2`)).toEqual(['Calc', 'Run'])
  })

  it('toggles picks into the same string whatever the order', () => {
    expect(togglePick(togglePick(null, 'b'), 'a')).toBe('a,b')
    expect(togglePick('a,b', 'a')).toBe('b')
    expect(togglePick('b', 'b')).toBeNull()
    expect(splitPicks(null)).toEqual([])
  })

  it('matches the tags set on the occurrence itself', () => {
    const lecture = occ({ effectiveTitle: 'Lecture', tags: [math] }, { id: 'a5', title: 'Lecture' })
    expect(filterOccurrences([...rows, lecture], { ...none, tag: 't2' }).map((o) => o.effectiveTitle)).toEqual(['Calc', 'Lecture'])
    expect(filterOccurrences([lecture], { ...none, tag: NONE_FILTER })).toHaveLength(0)
    expect(filterOccurrences([lecture], { ...none, search: 'math' })).toHaveLength(1)
  })

  it('filters by deadline, keeping the deadline itself', () => {
    const report = occ({ effectiveTitle: 'Report', linkedCount: 1 })
    const session = occ({ effectiveTitle: 'Session', deadlineOccurrenceId: report.id })
    const all = [report, session, occ({ effectiveTitle: 'Other' })]
    expect(filterOccurrences(all, { ...none, deadline: report.id }).map((o) => o.effectiveTitle)).toEqual(['Report', 'Session'])
    expect(filterOccurrences(all, { ...none, deadline: NONE_FILTER }).map((o) => o.effectiveTitle)).toEqual(['Report', 'Other'])
    expect(filterOccurrences(all, { ...none, deadline: 'gone' })).toHaveLength(0)
  })

  it('offers linked-to deadlines, pending soonest first, then the rest latest first', () => {
    const done = occ({ effectiveTitle: 'Done', startAt: at(1), status: 'done', linkedCount: 1 })
    const later = occ({ effectiveTitle: 'Later', startAt: at(20), linkedCount: 2 })
    const sooner = occ({ effectiveTitle: 'Sooner', startAt: at(10), linkedCount: 1 })
    const picked = occ({ effectiveTitle: 'Picked', startAt: at(30) })
    const titles = deadlineTargets([done, later, occ(), sooner, picked], picked.id).map((o) => o.effectiveTitle)
    expect(titles).toEqual(['Sooner', 'Later', 'Picked', 'Done'])
  })

  it('searches titles, tag names and notes', () => {
    expect(filterOccurrences(rows, { ...none, search: 'cs101' })).toHaveLength(2)
    expect(filterOccurrences(rows, { ...none, search: 'calc' })).toHaveLength(1)
    expect(filterOccurrences([occ({ notes: 'bring laptop' })], { ...none, search: 'laptop' })).toHaveLength(1)
  })
})

describe('groupOccurrences', () => {
  const cs = { id: 't1', name: 'CS101' }
  const math = { id: 't2', name: 'Math' }

  describe('by follow-up source', () => {
    const ref = (o: Occurrence) => ({
      id: o.id, effectiveTitle: o.effectiveTitle, startAt: o.startAt, endAt: o.endAt, isAllDay: o.isAllDay, status: o.status,
    })

    it('puts a source with its follow-ups, in source date order, and unlinked last', () => {
      const l2 = occ({ effectiveTitle: 'Lecture 02', startAt: at(9), followUpCount: 1 })
      const l1 = occ({ effectiveTitle: 'Lecture 01', startAt: at(2), followUpCount: 2 })
      const rows = [
        occ({ effectiveTitle: 'Loose', startAt: at(1) }),
        occ({ effectiveTitle: 'L02 read', startAt: at(10), sourceOccurrenceId: l2.id, source: ref(l2) }),
        l2,
        occ({ effectiveTitle: 'L01 practice', startAt: at(5), sourceOccurrenceId: l1.id, source: ref(l1) }),
        occ({ effectiveTitle: 'L01 revise', startAt: at(3), sourceOccurrenceId: l1.id, source: ref(l1) }),
        l1,
      ]
      const sections = groupOccurrences(rows, 'source', now)
      expect(sections.map((s) => s.key)).toEqual([l1.id, l2.id, NONE_BUCKET])
      expect(sections[0].label).toBe(`Lecture 01 - ${shortDate(at(2))}`)
      expect(sections[0].items.map((o) => o.effectiveTitle)).toEqual(['Lecture 01', 'L01 revise', 'L01 practice'])
      expect(sections[2].items.map((o) => o.effectiveTitle)).toEqual(['Loose'])
    })

    it('names the section from the follow-up when the source is filtered out', () => {
      const lecture = occ({ effectiveTitle: 'Lecture 01', status: 'done', followUpCount: 1 })
      const sections = groupOccurrences([occ({ sourceOccurrenceId: lecture.id, source: ref(lecture) })], 'source', now)
      expect(sections).toHaveLength(1)
      expect(sections[0].key).toBe(lecture.id)
      expect(sections[0].label).toBe('Lecture 01')
    })
  })

  it('orders the when buckets and drops empty ones', () => {
    const rows = [
      occ({ status: 'skipped' }),
      occ({ status: 'done' }),
      occ({ startAt: at(20) }),
      occ({ isOverdue: true, startAt: at(1) }),
    ]
    const sections = groupOccurrences(rows, 'when', now)
    expect(sections.map((s) => s.key)).toEqual(['overdue', 'upcoming', 'done', 'skipped'])
    expect(sections[0].tone).toBe('overdue')
  })

  it('lists an occurrence under every tag and puts untagged last', () => {
    const rows = [
      occ({ effectiveTitle: 'Both', tags: [math, cs] }),
      occ({ effectiveTitle: 'Untagged' }, { id: 'a2' }),
    ]
    const sections = groupOccurrences(rows, 'tag', now)
    expect(sections.map((s) => s.label)).toEqual(['CS101', 'Math', 'No tag'])
    expect(sections[0].items.map((o) => o.effectiveTitle)).toEqual(['Both'])
    expect(sections[2].key).toBe(NONE_BUCKET)
  })

  it('groups by the occurrence tags, not the activity list', () => {
    const rows = [
      occ({ effectiveTitle: 'Calc', tags: [math] }, { id: 'a1', title: 'Lecture', tags: [cs, math] }),
      occ({ effectiveTitle: 'Physics' }, { id: 'a1', title: 'Lecture', tags: [cs, math] }),
    ]
    const sections = groupOccurrences(rows, 'tag', now)
    expect(sections.map((s) => s.label)).toEqual(['Math', 'No tag'])
    expect(sections[0].items.map((o) => o.effectiveTitle)).toEqual(['Calc'])
  })

  it('groups by activity and sorts each section by date with undated last', () => {
    const rows = [
      occ({ effectiveTitle: 'Floating' }),
      occ({ effectiveTitle: 'Later', startAt: at(20) }),
      occ({ effectiveTitle: 'Sooner', startAt: at(10) }),
    ]
    const sections = groupOccurrences(rows, 'activity', now)
    expect(sections).toHaveLength(1)
    expect(sections[0].items.map((o) => o.effectiveTitle)).toEqual(['Sooner', 'Later', 'Floating'])
  })

  it('returns one headerless section for none and nothing for an empty list', () => {
    expect(groupOccurrences([occ()], 'none', now)).toMatchObject([{ key: 'all', label: null }])
    expect(groupOccurrences([], 'when', now)).toEqual([])
  })
})

describe('manual order', () => {
  it('puts ranked occurrences first by rank, then the rest in the section order', () => {
    const rows = [
      occ({ effectiveTitle: 'Sooner', startAt: at(10) }),
      occ({ effectiveTitle: 'Pinned last', startAt: at(9), sortOrder: 5 }),
      occ({ effectiveTitle: 'Later', startAt: at(20) }),
      occ({ effectiveTitle: 'Pinned first', startAt: at(30), sortOrder: 2 }),
    ]
    const sections = groupOccurrences(rows, 'activity', now)
    expect(sections[0].items.map((o) => o.effectiveTitle)).toEqual(['Pinned first', 'Pinned last', 'Sooner', 'Later'])
  })

  it('ignores ranks under any other sort', () => {
    const rows = [
      occ({ effectiveTitle: 'B', startAt: at(10), createdAt: '2026-01-03T00:00:00Z' }),
      occ({ effectiveTitle: 'C', startAt: at(30), createdAt: '2026-01-01T00:00:00Z', sortOrder: 0 }),
      occ({ effectiveTitle: 'A', startAt: at(20), createdAt: '2026-01-02T00:00:00Z', sortOrder: 1 }),
    ]
    const titles = (sort: OccurrenceSort) =>
      groupOccurrences(rows, 'activity', now, [sort])[0].items.map((o) => o.effectiveTitle)
    expect(titles('manual')).toEqual(['C', 'A', 'B'])
    expect(titles('date')).toEqual(['B', 'A', 'C'])
    expect(titles('latest')).toEqual(['C', 'A', 'B'])
    expect(titles('title')).toEqual(['A', 'B', 'C'])
    expect(titles('created')).toEqual(['B', 'A', 'C'])
    expect(titles('oldest')).toEqual(['C', 'A', 'B'])
  })

  it('breaks each level\'s ties with the next', () => {
    const lab = occ({ effectiveTitle: 'Lab 3', startAt: at(20), linkedCount: 2 })
    const deadline = { id: lab.id, effectiveTitle: 'Lab 3', startAt: at(20), endAt: null, isAllDay: false, status: 'pending' as const }
    const rows = [
      occ({ effectiveTitle: 'Write', startAt: at(12), deadline, deadlineOccurrenceId: lab.id }),
      occ({ effectiveTitle: 'Loose', startAt: at(5) }),
      lab,
      occ({ effectiveTitle: 'Measure', startAt: at(15), deadline, deadlineOccurrenceId: lab.id, sortOrder: 0 }),
    ]
    const titles = (sort: OccurrenceSort[]) =>
      groupOccurrences(rows, 'none', now, sort)[0].items.map((o) => o.effectiveTitle)
    expect(titles(['deadline'])).toEqual(['Write', 'Measure', 'Lab 3', 'Loose'])
    expect(titles(['deadline', 'title'])).toEqual(['Lab 3', 'Measure', 'Write', 'Loose'])
    expect(titles(['deadline', 'manual', 'latest'])).toEqual(['Measure', 'Lab 3', 'Write', 'Loose'])
  })

  it('trades held ranks and gives unranked ones fresh ranks after every ranked one', () => {
    const a = occ({ sortOrder: 0 })
    const b = occ({ sortOrder: 1 })
    const c = occ({ sortOrder: 2 })
    const d = occ()
    const out = applyReorder([a, b, c, d], [d.id, c.id, a.id])
    const rank = (id: string) => out.find((o) => o.id === id)!.sortOrder
    expect([rank(d.id), rank(c.id), rank(a.id), rank(b.id)]).toEqual([0, 2, 3, 1])
  })
})

describe('lists', () => {
  const view: OccurrenceView = { status: 'open', category: null, tag: 't1', goal: null, deadline: 'd1', search: ' milk ', group: 'when', sort: ['deadline', 'title'] }

  it('round-trips a view through the saved list shape', () => {
    const body = listBody('  Errands ', view)
    expect(body).toEqual({ name: 'Errands', status: 'open', category: null, tag: 't1', goal: null, deadline: 'd1', search: 'milk', groupBy: 'when', sort: ['deadline', 'title'] })
    const back = viewFromList({ id: 'l1', ...body })
    expect(sameView(back, view)).toBe(true)
  })

  it('drops the status when a list filters the calendar', () => {
    const f = listFilters({ id: 'l1', name: 'x', status: 'open', category: 'c1', tag: null, goal: null, deadline: null, search: null, groupBy: null, sort: null, isPinned: true })
    const done = occ({ status: 'done' }, { category: { id: 'c1' } as Activity['category'] })
    expect(filterOccurrences([done, occ()], f)).toEqual([done])
  })

  it('defaults a list without grouping or sort to when and manual, and treats an empty search as none', () => {
    const v = viewFromList({ id: 'l1', name: 'x', status: 'done', category: null, tag: null, goal: null, deadline: null, search: null, groupBy: null, sort: null, isPinned: false })
    expect(v.group).toBe('when')
    expect(v.sort).toEqual(['manual'])
    expect(parseSort(['title', 'bogus', 'title'])).toEqual(['title'])
    expect(parseSort(['bogus'])).toEqual(['manual'])
    expect(v.search).toBe('')
    expect(listBody('x', { ...v, search: '   ' }).search).toBeNull()
  })

  it('sees a grouping change as a difference but not as narrowing', () => {
    const regrouped = { ...view, group: 'tag' as const }
    expect(sameView(view, regrouped)).toBe(false)
    expect(sameView(view, { ...view, sort: ['deadline'] })).toBe(false)
    expect(sameView(view, { ...view, sort: ['deadline', 'title'] })).toBe(true)
    const plain = { ...view, status: 'all' as const, tag: null, deadline: null, search: '' }
    expect(isNarrowed(plain)).toBe(false)
    expect(isNarrowed({ ...plain, group: 'tag' })).toBe(false)
    expect(isNarrowed({ ...plain, category: 'none' })).toBe(true)
    expect(isNarrowed({ ...plain, deadline: 'none' })).toBe(true)
    expect(isNarrowed({ ...plain, status: 'open' })).toBe(true)
  })

  it('borrows its look from the goal, then the category, else none', () => {
    const goals = [
      { id: 'g1', icon: 'Flag', color: '#ff0000' },
      { id: 'g2', icon: null, color: null },
    ]
    const categories = [{ id: 'c1', icon: 'Leaf', color: '#00ff00' }]
    expect(listLook({ goal: 'g1', category: 'c1' }, goals, categories)).toEqual({ icon: 'Flag', color: '#ff0000' })
    expect(listLook({ goal: 'g2', category: 'c1' }, goals, categories)).toEqual({ icon: 'Leaf', color: '#00ff00' })
    expect(listLook({ goal: null, category: 'c0,c1' }, goals, categories)).toEqual({ icon: 'Leaf', color: '#00ff00' })
    expect(listLook({ goal: 'gone', category: null }, goals, categories)).toBeNull()
    expect(listLook({ goal: 'none', category: 'none' }, goals, categories)).toBeNull()
  })
})

describe('relatedSections', () => {
  const deadline = occ({ effectiveTitle: 'Lab 3 report', endAt: '2026-10-20T10:00:00Z' })
  const lecture = occ({ effectiveTitle: 'Lecture 01', startAt: '2026-10-01T10:00:00Z' })
  const session = occ({
    startAt: '2026-10-10T10:00:00Z',
    deadlineOccurrenceId: deadline.id,
    sourceOccurrenceId: lecture.id,
  })
  const otherSession = occ({ startAt: '2026-10-05T10:00:00Z', deadlineOccurrenceId: deadline.id })
  const sibling = occ({ startAt: '2026-10-02T10:00:00Z', sourceOccurrenceId: lecture.id })
  const unrelated = occ({ startAt: '2026-10-03T10:00:00Z' })
  const all = [deadline, lecture, session, otherSession, sibling, unrelated]

  const shape = (o: Occurrence) =>
    relatedSections(all, o).map((s) => [s.key, s.items.map((i) => i.id)])

  it('shows a session its target, fellow sessions, source and siblings, never itself', () => {
    expect(shape(session)).toEqual([
      ['deadline', [deadline.id]],
      ['sessions', [otherSession.id]],
      ['source', [lecture.id]],
      ['related', [sibling.id]],
    ])
  })

  it('shows a target its sessions and a source its follow-ups, in date order', () => {
    expect(shape(deadline)).toEqual([['sessions', [otherSession.id, session.id]]])
    expect(shape(lecture)).toEqual([['related', [sibling.id, session.id]]])
  })

  it('has nothing for an unlinked occurrence', () => {
    expect(shape(unrelated)).toEqual([])
    expect(hasRelated(unrelated)).toBe(false)
    expect(hasRelated({ ...deadline, linkedCount: 2 })).toBe(true)
    expect(hasRelated(sibling)).toBe(true)
  })
})
