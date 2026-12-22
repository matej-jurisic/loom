import { keyOf, parseDay } from '@/components/events/OccurrenceHeatmap'
import type { Occurrence } from '@/lib/types'

export interface Summary {
  done: number
  skipped: number
  pending: number
  lastDoneLabel: string | null
  /** Median days between consecutive completion days; null until there are two of them. */
  medianGapDays: number | null
  /** Most common quarter-hour start across timed completions, "HH:mm". */
  usualStartTime: string | null
  /** Median measured length across completions. */
  usualDurationMinutes: number | null
  recent: Occurrence[]
}

export function summarise(occurrences: Occurrence[]): Summary {
  let done = 0, skipped = 0, pending = 0
  for (const o of occurrences) {
    if (o.status === 'done') done++
    else if (o.status === 'skipped') skipped++
    else pending++
  }

  const doneDates = occurrences
    .filter((o) => o.status === 'done' && o.startAt)
    .map((o) => new Date(o.startAt!))
    .sort((a, b) => b.getTime() - a.getTime())

  const now = Date.now()
  const recent = occurrences
    .filter((o) => o.startAt && !(o.status === 'pending' && new Date(o.startAt).getTime() > now))
    .sort((a, b) => new Date(b.startAt!).getTime() - new Date(a.startAt!).getTime())

  const completions = occurrences.filter((o) => o.status === 'done')

  return {
    done, skipped, pending,
    lastDoneLabel: doneDates.length > 0 ? relativeDayLabel(doneDates[0]) : null,
    medianGapDays: medianGap(doneDates),
    usualStartTime: modeStartTime(completions),
    usualDurationMinutes: median(completions.map(lengthOf).filter((m): m is number => m != null)),
    recent,
  }
}

export function cadenceLabel(summary: Summary): string | null {
  if (summary.medianGapDays == null) return null
  return `Every ${Math.max(1, summary.medianGapDays)}d`
}

/**
 * Median gap between consecutive completion *days*, not occurrences: two sessions on one day are one
 * day's worth of the habit, and counting them separately would report a zero-day cadence.
 */
function medianGap(doneDatesDesc: Date[]): number | null {
  const days = [...new Set(doneDatesDesc.map(keyOf))]
    .map((k) => parseDay(k).getTime())
    .sort((a, b) => a - b)
  if (days.length < 2) return null
  return median(days.slice(1).map((t, i) => Math.round((t - days[i]) / 86400000)))
}

/** Most common start rounded to a quarter hour. An all-day row is anchored at midnight, not a time. */
function modeStartTime(completions: Occurrence[]): string | null {
  const counts = new Map<string, number>()
  for (const o of completions) {
    if (!o.startAt || o.isAllDay) continue
    const d = new Date(o.startAt)
    const rounded = new Date(d)
    rounded.setMinutes(Math.round(d.getMinutes() / 15) * 15, 0, 0)
    const key = hhmm(rounded)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  if (counts.size === 0) return null
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
}

/** Measured span when both ends exist. An all-day row has no span. */
function lengthOf(o: Occurrence): number | null {
  if (!o.startAt || !o.endAt || o.isAllDay) return null
  const mins = Math.round((new Date(o.endAt).getTime() - new Date(o.startAt).getTime()) / 60000)
  return mins > 0 ? mins : null
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid]
}

export function durationLabel(mins: number | null): string | null {
  if (!mins || mins <= 0) return null
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

/** "Today", "Yesterday", or "12d ago" - a count, not a date: the question is how long it has been. */
function relativeDayLabel(d: Date): string {
  const days = daysBetween(d, new Date())
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return `${days}d ago`
}

/** Whole days between two instants, counted on local calendar days rather than by elapsed hours. */
function daysBetween(from: Date, to: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime()
  return Math.round((b - a) / 86400000)
}

export function hhmm(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
