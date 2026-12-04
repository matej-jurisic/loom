import type { InsightsActivity, Occurrence } from '@/lib/types'

export function formatTime(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m}min`
  if (m === 0) return `${h}h`
  return `${h}h ${m}min`
}

export function activitiesFromOccurrences(occurrences: Occurrence[]): InsightsActivity[] {
  const byActivity = new Map<string, InsightsActivity>()

  for (const o of occurrences) {
    if (o.status !== 'done' || !o.startAt || !o.endAt || o.isAllDay) continue
    const minutes = Math.floor((new Date(o.endAt).getTime() - new Date(o.startAt).getTime()) / 60000)
    if (minutes <= 0) continue

    let entry = byActivity.get(o.activity.id)
    if (!entry) {
      entry = {
        activityId: o.activity.id,
        title: o.activity.title,
        categoryColor: o.activity.category?.color ?? null,
        timeMinutes: 0,
        count: 0,
      }
      byActivity.set(o.activity.id, entry)
    }
    entry.timeMinutes += minutes
    entry.count++
  }

  return [...byActivity.values()].sort((a, b) => b.timeMinutes - a.timeMinutes || b.count - a.count)
}

export function ActivityList({ activities }: { activities: InsightsActivity[] }) {
  if (activities.length === 0) {
    return (
      <div className="rounded-lg border border-border px-4 py-8 text-center">
        <p className="text-sm text-muted-foreground">
          No timed activities in this period.
        </p>
      </div>
    )
  }

  const max = Math.max(...activities.map((a) => a.timeMinutes))

  return (
    <div className="overflow-hidden rounded-lg border border-border">
      <ul className="divide-y divide-border">
        {activities.map((a) => (
          <li key={a.activityId} className="flex flex-col gap-1.5 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm text-foreground">{a.title}</span>
              <span className="ml-auto shrink-0 text-sm tabular-nums text-foreground">
                {formatTime(a.timeMinutes)}
              </span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${(a.timeMinutes / max) * 100}%`,
                  backgroundColor: a.categoryColor ?? 'var(--primary)',
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
