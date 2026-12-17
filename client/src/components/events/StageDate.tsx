import { CalendarClock } from 'lucide-react'
import type { OccurrenceSubtask } from '@/lib/types'
import { parseDayKey, shortDate } from '@/lib/dates'

/** A stage's date beside its subtask title, red once the server calls it missed. */
export function StageDate({ subtask }: { subtask: OccurrenceSubtask }) {
  if (!subtask.dueDate) return null
  return (
    <span
      className={`flex shrink-0 items-center gap-1 font-mono text-[11px] ${
        subtask.isMissed ? 'text-destructive' : 'text-muted-foreground'
      }`}
    >
      <CalendarClock className="h-3 w-3" strokeWidth={2} />
      {shortDate(parseDayKey(subtask.dueDate))}
    </span>
  )
}
