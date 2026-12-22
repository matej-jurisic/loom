import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Maximize2, Pencil } from 'lucide-react'
import { ActivityModal } from '@/components/activities/ActivityModal'
import { ActivityHistoryModal } from '@/components/activities/ActivityHistoryModal'
import { CategoryIcon } from '@/components/categories/categoryIcons'
import { EventModal } from '@/components/events/EventModal'
import { OccurrenceHeatmap } from '@/components/events/OccurrenceHeatmap'
import { OccurrenceListRow } from '@/components/events/OccurrenceListRow'
import { GoalTile } from '@/components/goals/GoalIcon'
import { useGoalActions } from '@/components/goals/useGoalActions'
import { activitiesFromOccurrences, formatTime } from '@/components/insights/TimeByActivityList'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { activitiesApi, categoriesApi, goalsApi, occurrencesApi, tagsApi } from '@/lib/api'
import { TIER_META, endLabel, goalColor, isStaleGoal, recencyLabel } from '@/lib/goals'
import { cadenceLabel, durationLabel, summarise } from '@/lib/occurrenceHistory'
import { compareByDate, formatOccurrenceDate } from '@/lib/occurrenceView'
import type { Activity, Goal, Occurrence } from '@/lib/types'

const MAX_ROWS = 12

const headingCls = 'text-xs font-semibold uppercase tracking-wide text-muted-foreground'

/** The picked goal on the wide Goals page: two grid columns, the goal itself and its occurrences. */
export function GoalDetail({ goal, onEdit }: { goal: Goal; onEdit: (g: Goal) => void }) {
  const navigate = useNavigate()
  const { menuItems, isPending, statusError, dialog } = useGoalActions(goal)
  const [editing, setEditing] = useState<Occurrence | undefined>()
  const [editingActivity, setEditingActivity] = useState<Activity | undefined>()
  const [historyFor, setHistoryFor] = useState<Activity | null>(null)

  // The same keys as the History and Activities dialogs, so they share a cache entry.
  const { data: occurrences } = useQuery({
    queryKey: ['events', 'goal', goal.id],
    queryFn: () => occurrencesApi.list({ goalId: goal.id }),
  })
  const { data: activities } = useQuery({
    queryKey: ['activities', 'goal', goal.id],
    queryFn: () => activitiesApi.list({ goalId: goal.id }),
  })

  const { data: goals = [] } = useQuery({ queryKey: ['goals'], queryFn: () => goalsApi.list() })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: categoriesApi.list })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: tagsApi.list })

  const summary = useMemo(() => summarise(occurrences ?? []), [occurrences])
  const open = useMemo(
    () => (occurrences ?? []).filter((o) => o.status === 'pending').sort((a, b) => compareByDate(a, b)),
    [occurrences],
  )
  const recent = useMemo(
    () => (occurrences ?? []).filter((o) => o.status !== 'pending').sort((a, b) => compareByDate(a, b, true)),
    [occurrences],
  )
  const rows = useMemo(() => {
    const minutes = new Map(activitiesFromOccurrences(occurrences ?? []).map((a) => [a.activityId, a.timeMinutes]))
    return (activities ?? [])
      .map((a) => ({ activity: a, minutes: minutes.get(a.id) ?? 0 }))
      .sort((a, b) => b.minutes - a.minutes || a.activity.title.localeCompare(b.activity.title))
  }, [activities, occurrences])
  const maxMinutes = Math.max(1, ...rows.map((r) => r.minutes))

  const isClosed = goal.status === 'closed'
  const ended = goal.daysUntilEnd !== null && goal.daysUntilEnd < 0
  const ends = isClosed ? null : endLabel(goal.daysUntilEnd)
  const color = goal.color ?? goalColor(goal)
  const stats = [
    { label: 'Cadence', value: cadenceLabel(summary) },
    { label: 'Usual time', value: summary.usualStartTime },
    { label: 'Usual length', value: durationLabel(summary.usualDurationMinutes) },
    { label: 'Done', value: occurrences ? String(summary.done) : null },
  ]

  function occurrenceSection(title: string, list: Occurrence[]) {
    if (list.length === 0) return null
    return (
      <section className="p-5">
        <div className="mb-2 flex items-center gap-1.5 px-1">
          <h3 className={`flex flex-1 items-center gap-1.5 ${headingCls}`}>
            {title}
            <span className="font-mono font-normal text-muted-foreground/70">{list.length}</span>
          </h3>
          {list.length > MAX_ROWS && (
            <button
              type="button"
              onClick={() => navigate(`/occurrences/all?goal=${goal.id}`)}
              aria-label="View all occurrences"
              title="View all occurrences"
              className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              <Maximize2 className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}
        </div>
        <ul className="rounded-lg border border-border">
          {list.slice(0, MAX_ROWS).map((o) => (
            <OccurrenceListRow
              key={o.id}
              occurrence={o}
              withinGoalId={goal.id}
              timeText={formatOccurrenceDate(o) || null}
              onEdit={setEditing}
              onEditActivity={setEditingActivity}
            />
          ))}
        </ul>
      </section>
    )
  }

  return (
    <>
      <div className="scroll-slim [scrollbar-gutter:auto]! min-w-0 divide-y divide-border overflow-y-auto">
        <div className="px-6 py-5">
          <div className="flex items-start gap-3.5">
            {goal.icon || goal.color ? (
              <GoalTile icon={goal.icon} color={goal.color} />
            ) : (
              <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} />
            )}
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold leading-tight text-foreground">{goal.title}</h2>
              <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                <span>{isClosed ? 'Closed' : goal.kind === 'track' ? 'Track' : TIER_META[goal.status as keyof typeof TIER_META].label}</span>
                {goal.daysSinceLastOccurrence !== null && (
                  <span className={isStaleGoal(goal) ? 'font-medium text-foreground' : ''}>{recencyLabel(goal.daysSinceLastOccurrence)}</span>
                )}
                {ends && <span className={ended ? 'font-medium text-foreground' : ''}>{ends}</span>}
              </p>
            </div>
            <button
              onClick={() => onEdit(goal)}
              aria-label="Edit goal"
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Pencil className="h-4 w-4" strokeWidth={2} />
            </button>
            <ActionMenu items={menuItems} disabled={isPending} ariaLabel={`Actions for ${goal.title}`} />
          </div>
          {goal.description && <p className="mt-3 whitespace-pre-wrap text-sm text-foreground">{goal.description}</p>}
          {goal.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{goal.notes}</p>}
          {statusError && <p className="mt-2 text-xs text-destructive">{statusError}</p>}
        </div>

        <div className="grid grid-cols-4 divide-x divide-border">
          {stats.map((s) => (
            <div key={s.label} className="px-4 py-3 first:pl-6">
              <p className="truncate text-xs text-muted-foreground">{s.label}</p>
              <p className="text-base font-semibold tabular-nums text-foreground">{s.value ?? '-'}</p>
            </div>
          ))}
        </div>

        {goal.heatmap && (
          <div className="px-6 py-5">
            <OccurrenceHeatmap heatmap={goal.heatmap} color={color} weeks={37} showWeekdays />
          </div>
        )}

        {rows.length > 0 && (
          <section className="px-6 py-5">
            <h3 className={`mb-2 ${headingCls}`}>Time by activity</h3>
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
              {rows.map(({ activity: a, minutes }) => (
                <li key={a.id}>
                  <button
                    onClick={() => setHistoryFor(a)}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/40"
                  >
                    <CategoryIcon icon={a.category?.icon} color={a.category?.color ?? 'var(--color-muted-foreground)'} size={15} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2 text-sm text-foreground">
                        <span className="truncate">{a.title}</span>
                        {minutes > 0 && <span className="ml-auto shrink-0 tabular-nums">{formatTime(minutes)}</span>}
                      </span>
                      <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-full"
                          style={{ width: `${(minutes / maxMinutes) * 100}%`, backgroundColor: a.category?.color ?? 'var(--primary)' }}
                        />
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="scroll-slim [scrollbar-gutter:auto]! min-w-0 divide-y divide-border overflow-y-auto">
        {occurrenceSection('Open', open)}
        {occurrenceSection('Recent', recent)}
      </div>

      {dialog}
      <ActivityHistoryModal open={historyFor !== null} activity={historyFor} onClose={() => setHistoryFor(null)} />
      <EventModal
        key={editing?.id ?? 'none'}
        open={editing !== undefined}
        onClose={() => setEditing(undefined)}
        occurrence={editing}
      />
      <ActivityModal
        key={editingActivity?.id ?? 'no-activity'}
        open={editingActivity !== undefined}
        onClose={() => setEditingActivity(undefined)}
        activity={editingActivity}
        goals={goals}
        categories={categories}
        tags={tags}
      />
    </>
  )
}
