import { describe, expect, it } from 'vitest'
import type { Occurrence, OccurrenceSubtask } from './types'
import { nextStage, stagesOn, unfinishedEntries } from './stages'

function sub(title: string, dueDate: string | null, isDone = false): OccurrenceSubtask {
  return { id: title, occurrenceId: 'o', title, isDone, dueDate, planLeadDays: null, isMissed: false, createdAt: '' }
}

function occ(id: string, subtasks: OccurrenceSubtask[], status: Occurrence['status'] = 'pending'): Occurrence {
  return { id, status, subtasks } as Occurrence
}

describe('stagesOn', () => {
  it('lists dated subtasks of pending occurrences on that day, ticked ones included', () => {
    const a = occ('a', [sub('Draft', '2026-04-15'), sub('Figures', '2026-04-15', true), sub('Edit', '2026-05-01')])
    const done = occ('b', [sub('Other', '2026-04-15')], 'done')
    expect(stagesOn([a, done], '2026-04-15').map((s) => s.subtask.title)).toEqual(['Draft', 'Figures'])
  })
})

describe('nextStage', () => {
  it('is the earliest unticked dated subtask', () => {
    const o = occ('a', [sub('Later', '2026-05-01'), sub('Plain', null), sub('Done', '2026-03-01', true), sub('Soon', '2026-04-15')])
    expect(nextStage(o)?.title).toBe('Soon')
  })

  it('is null without an open dated subtask', () => {
    expect(nextStage(occ('a', [sub('Plain', null), sub('Done', '2026-03-01', true)]))).toBeNull()
  })
})

describe('unfinishedEntries', () => {
  const missed = (title: string, day: string) => ({ ...sub(title, day), isMissed: true })

  it("gives each undated occurrence's missed stage a row, oldest first, unless it is behind itself", () => {
    const ahead = occ('ahead', [missed('Second', '2026-04-12'), missed('First', '2026-04-10'), sub('Later', '2026-05-01')])
    const behind = { ...occ('behind', [missed('Hidden', '2026-04-01')]), isBehind: true, startAt: '2026-04-11T10:00:00Z', endAt: null }
    const rows = unfinishedEntries([ahead, behind, occ('fine', [sub('Open', '2026-05-01')])], new Date(2026, 3, 13))
    expect(rows.map((r) => (r.kind === 'stage' ? r.subtask.title : r.occurrence.id))).toEqual(['First', 'behind', 'Second'])
  })

  it('leaves the missed stages of an occurrence still to come to Upcoming', () => {
    const coming = { ...occ('a', [missed('Draft', '2026-04-10')]), startAt: null, endAt: '2026-04-20T10:00:00Z' }
    expect(unfinishedEntries([coming], new Date(2026, 3, 13))).toEqual([])
  })
})
