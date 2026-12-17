import type { Occurrence, OccurrenceSubtask } from './types'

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

/** Any stage the server calls missed: the occurrence belongs in Unfinished without being behind itself. */
export function hasMissedStage(occurrence: Occurrence): boolean {
  return occurrence.subtasks.some((s) => s.isMissed)
}
