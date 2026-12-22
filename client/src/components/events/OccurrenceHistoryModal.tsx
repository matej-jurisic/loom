import { useEffect, useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import {
  OccurrenceHeatmap, addDays, keyOf, startOfWeek,
  type HeatmapDayCounts, type HeatmapWindow,
} from '@/components/events/OccurrenceHeatmap'
import { ActivityList, activitiesFromOccurrences } from '@/components/insights/TimeByActivityList'
import { toastError } from '@/store/toasts'
import type { Occurrence } from '@/lib/types'
import { weekdayDate } from '@/lib/dates'
import { cadenceLabel, durationLabel, hhmm, summarise } from '@/lib/occurrenceHistory'

/** Columns in the heatmap, one per week. Both are suffixes of the same window, with counts picked so
 *  the squares land near 14px inside the modal's fixed width. */
const HEATMAP_WEEKS_NARROW = 18
const HEATMAP_WEEKS_WIDE = 26

export function OccurrenceHistoryModal({
  open,
  title,
  meta,
  queryKey,
  queryFn,
  color = 'var(--color-primary)',
  onClose,
}: {
  open: boolean
  title: string
  meta?: ReactNode
  queryKey: readonly unknown[]
  queryFn: () => Promise<Occurrence[]>
  color?: string
  onClose: () => void
}) {
  const { data: occurrences, isError, error } = useQuery({
    queryKey,
    queryFn,
    enabled: open,
  })

  useEffect(() => {
    if (open && isError) {
      toastError(error)
      onClose()
    }
  }, [open, isError, error, onClose])

  const summary = useMemo(() => summarise(occurrences ?? []), [occurrences])
  const timeByActivity = useMemo(() => activitiesFromOccurrences(occurrences ?? []), [occurrences])

  return (
    <Modal
      open={open && !!occurrences}
      onClose={onClose}
      title={`${title} - history`}
      footer={<Button variant="ghost" onClick={onClose}>Close</Button>}
    >
      {meta}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Last done" value={summary.lastDoneLabel} />
        <Stat label="Cadence" value={cadenceLabel(summary)} />
        <Stat label="Usual time" value={summary.usualStartTime} />
        <Stat label="Usual length" value={durationLabel(summary.usualDurationMinutes)} />
      </div>

      <HistoryHeatmap occurrences={occurrences ?? []} color={color} />

      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Recent
          </h3>
          <span className="text-[11px] text-muted-foreground">
            {summary.done} done, {summary.skipped} skipped, {summary.pending} pending
          </span>
        </div>
        {summary.recent.length === 0 ? (
          <p className="flex h-24 items-center justify-center rounded-lg border border-border px-3 text-center text-sm text-muted-foreground">
            Nothing recorded yet.
          </p>
        ) : (
          <ul className="flex max-h-60 flex-col divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {summary.recent.map((o) => <RecentRow key={o.id} occ={o} />)}
          </ul>
        )}
      </div>

      {timeByActivity.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Time by activity
          </h3>
          <ActivityList activities={timeByActivity} />
        </div>
      )}
    </Modal>
  )
}

function Stat({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="rounded-lg border border-border bg-muted/40 px-2.5 py-2">
      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-0.5 text-sm ${value ? 'text-foreground' : 'text-muted-foreground'}`}>
        {value ?? 'Unknown'}
      </p>
    </div>
  )
}

/**
 * The same grid the Goals page draws, on this activity's own occurrences: a column per week, a row
 * per weekday, the current week last. A habit that only ever happens at the weekend is then a
 * horizontal stripe, and one that lapsed a month ago stops partway across. This is the part the
 * activities page cannot do: a flat list makes you reconstruct the rhythm yourself.
 *
 * Goals get their window from the server; this one is built here, like every other figure in the
 * dialog, so any caller can open it with just an activity.
 */
function HistoryHeatmap({
  occurrences,
  color,
}: {
  occurrences: Occurrence[]
  color: string
}) {
  const heatmap = useMemo(() => buildHeatmap(occurrences), [occurrences])

  return (
    <div>
      <div className="sm:hidden">
        <OccurrenceHeatmap heatmap={heatmap} color={color} weeks={HEATMAP_WEEKS_NARROW} showWeekdays />
      </div>
      <div className="hidden sm:block">
        <OccurrenceHeatmap heatmap={heatmap} color={color} weeks={HEATMAP_WEEKS_WIDE} showWeekdays />
      </div>
    </div>
  )
}

/**
 * Per-day counts over the widest window either layout draws, ending today. Unlike the goal payload
 * this keeps `pending` as its own count: an activity's grid is read alongside its upcoming plans,
 * and a scheduled day is worth telling apart from an empty one.
 */
function buildHeatmap(occurrences: Occurrence[]): HeatmapWindow {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const first = addDays(startOfWeek(today), -7 * (HEATMAP_WEEKS_WIDE - 1))

  const byDay = new Map<string, HeatmapDayCounts>()
  for (const o of occurrences) {
    if (!o.startAt) continue
    const day = new Date(o.startAt)
    day.setHours(0, 0, 0, 0)
    if (day < first || day > today) continue
    const key = keyOf(day)
    let entry = byDay.get(key)
    if (!entry) {
      entry = { date: key, done: 0, skipped: 0, pending: 0 }
      byDay.set(key, entry)
    }
    if (o.status === 'done') entry.done++
    else if (o.status === 'skipped') entry.skipped++
    else entry.pending = (entry.pending ?? 0) + 1
  }

  return { start: keyOf(first), end: keyOf(today), days: [...byDay.values()] }
}

function RecentRow({ occ }: { occ: Occurrence }) {
  const dotCls =
    occ.status === 'done'    ? 'bg-primary' :
    occ.status === 'skipped' ? 'bg-muted-foreground' :
                               'border border-border bg-background'
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <span className={`h-2 w-2 shrink-0 rounded-full ${dotCls}`} />
      <div className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{occ.effectiveTitle}</span>
        <span className="block text-[11px] text-muted-foreground">
          {weekdayDate(occ.startAt!)}
          {!occ.isAllDay && (
            <span className="ml-2 font-mono">
              {hhmm(new Date(occ.startAt!))}
              {occ.endAt && ` – ${hhmm(new Date(occ.endAt))}`}
            </span>
          )}
        </span>
        {occ.status === 'done' && occ.notes && (
          <span className="mt-0.5 block whitespace-pre-line text-xs text-muted-foreground">{occ.notes}</span>
        )}
      </div>
      <span className="shrink-0 text-[11px] capitalize text-muted-foreground">
        {occ.status === 'pending' ? (occ.isPlanned ? 'planned' : 'pending') : occ.status}
      </span>
    </li>
  )
}
