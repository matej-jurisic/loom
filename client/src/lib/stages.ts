import type { Occurrence, OccurrenceSubtask } from './types'
import { parseDayKey } from './dates'

/** A dated subtask, with the occurrence it belongs to. */
export interface Stage {
  occurrence: Occurrence
  subtask: OccurrenceSubtask
}

/** Stages of pending occurrences due on the given "yyyy-MM-dd" day, in subtask order. */
export function stagesOn(occurrences: Occurrence[], day: string): Stage[] {
  const out: Stage[] = []
  for (const occurrence of occurrences) {
    if (occurrence.status !== 'pending') continue
    for (const subtask of occurrence.subtasks)
      if (subtask.dueDate === day) out.push({ occurrence, subtask })
  }
  return out
}

/** The occurrence's first unticked stage, by date: what a row shows as "next". */
export function nextStage(occurrence: Occurrence): OccurrenceSubtask | null {
  let best: OccurrenceSubtask | null = null
  for (const s of occurrence.subtasks)
    if (!s.isDone && s.dueDate && (!best || s.dueDate < best.dueDate!)) best = s
  return best
}

/** A row in the Plan's Unfinished: an occurrence that is behind, or a missed stage Upcoming cannot hold. */
export type UnfinishedEntry =
  | { kind: 'occurrence'; occurrence: Occurrence; date: Date }
  | { kind: 'stage'; occurrence: Occurrence; subtask: OccurrenceSubtask; date: Date }

/**
 * The Unfinished rows, oldest first. An occurrence that is itself behind covers its own missed stages,
 * and one dated from `today` (local midnight) on lists them in Upcoming, which leaves floating ones and
 * those already under way.
 */
export function unfinishedEntries(occurrences: Occurrence[], today: Date): UnfinishedEntry[] {
  const out: UnfinishedEntry[] = []
  for (const occurrence of occurrences) {
    if (occurrence.isBehind) {
      out.push({ kind: 'occurrence', occurrence, date: new Date((occurrence.startAt ?? occurrence.endAt)!) })
      continue
    }
    const at = occurrence.startAt ?? occurrence.endAt
    if (at && new Date(at) >= today) continue
    for (const subtask of occurrence.subtasks)
      if (subtask.isMissed) out.push({ kind: 'stage', occurrence, subtask, date: parseDayKey(subtask.dueDate!) })
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime())
}
