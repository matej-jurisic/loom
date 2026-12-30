import type { CSSProperties, HTMLAttributes, MouseEvent } from 'react'
import { Check, X, Clock, ListChecks, Flag, GripVertical, CornerDownRight } from 'lucide-react'
import type { Occurrence, OccurrenceSubtask } from '@/lib/types'
import { GoalBadge } from '@/components/goals/GoalBadge'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { CategoryIcon } from '@/components/categories/categoryIcons'
import { useOccurrenceActions, type OccurrenceActionHandlers } from '@/components/events/useOccurrenceActions'
import { nextStage } from '@/lib/stages'
import { parseDayKey, shortDate } from '@/lib/dates'
import { sessionGap, tracksSessions } from '@/lib/sessions'
import { SessionMarker } from '@/components/events/SessionMarker'
import { useStageToggle } from '@/components/events/useStageToggle'

function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h > 0 && m > 0) return `${h}h ${m}m`
  return h > 0 ? `${h}h` : `${m}m`
}

/** The title line's pills: the activity's short label, then goals. */
export function OccurrenceTitlePills({ occurrence, withinGoalId }: { occurrence: Occurrence; withinGoalId?: string }) {
  return (
    <>
      {occurrence.activity.shortLabel && (
        <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium leading-none text-muted-foreground">
          {occurrence.activity.shortLabel}
        </span>
      )}
      {occurrence.goals.filter((g) => g.id !== withinGoalId).map((g) => <GoalBadge key={g.id} goal={g} />)}
    </>
  )
}

/** The meta line's category and tags. */
export function OccurrenceMetaPills({ occurrence, hideCategory, compact }: { occurrence: Occurrence; hideCategory?: boolean; compact?: boolean }) {
  const cat = hideCategory ? null : occurrence.activity.category
  return (
    <>
      {cat && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground" title={compact ? cat.name : undefined}>
          <CategoryIcon icon={cat.icon} color={cat.color} size={11} strokeWidth={2} />
          {compact ? <span className="sr-only">{cat.name}</span> : cat.name}
        </span>
      )}
      {occurrence.tags.map((t) => (
        <span key={t.id} className="text-xs text-muted-foreground">
          #{t.name}
        </span>
      ))}
    </>
  )
}

/** Wiring from `SortableOccurrenceList`: the row becomes draggable by a grip in its left gutter. */
export interface RowDrag {
  ref: (el: HTMLElement | null) => void
  style: CSSProperties
  handle: HTMLAttributes<HTMLElement> & { ref: (el: HTMLElement | null) => void }
  dragging: boolean
}

interface OccurrenceListRowProps extends OccurrenceActionHandlers {
  occurrence: Occurrence
  /** Precomputed date/time label; each page formats its own. */
  timeText?: string | null
  daysLeft?: number
  /** With `daysLeft`: how far ahead the row's deadline shows on the Plan, null for no limit. */
  leadDays?: number | null
  compact?: boolean
  /** Stages listed inside the row, tickable in place, each dated by `stepText`. */
  steps?: OccurrenceSubtask[]
  stepText?: (step: OccurrenceSubtask) => string
  /** Leaves out the overdue tint and a missed stage's date ("Hide the past"). */
  hidePast?: boolean
  /** The goal whose page the row is on: leaves out that goal's pill and the category. */
  withinGoalId?: string
  drag?: RowDrag
  /** Multi-select: the whole row toggles, and its own controls are out of reach. */
  select?: { selected: boolean; onToggle: () => void }
}

export function OccurrenceListRow({ occurrence, timeText, daysLeft, leadDays = null, compact, steps = [], stepText, hidePast, withinGoalId, onEdit, onSchedule, onDuplicate, onEditActivity, onAddFollowUp, drag, select }: OccurrenceListRowProps) {
  const { menuItems, setStatus, dialogs, openSubtasks, openRelated, openSessions } = useOccurrenceActions(occurrence, { onEdit, onSchedule, onDuplicate, onEditActivity, onAddFollowUp })

  const toggleStage = useStageToggle()
  const hasSteps = steps.length > 0

  const isPending = occurrence.status === 'pending'
  const isDone = occurrence.status === 'done'
  const isSkipped = occurrence.status === 'skipped'
  const hasSubtasks = occurrence.subtasks.length > 0
  const completedCount = occurrence.subtasks.filter((s) => s.isDone).length
  const next = nextStage(occurrence)
  const stage = hidePast && next?.isMissed ? null : next
  const showSessions = daysLeft !== undefined && tracksSessions(occurrence)
  const gap = showSessions ? sessionGap(occurrence, daysLeft, leadDays) : null
  const cat = withinGoalId ? null : occurrence.activity.category
  const deadline = occurrence.deadline
  const source = occurrence.source
  // On a compact row the category is a lone icon, so it is glued to what precedes it rather than
  // left to wrap onto a line of its own.
  const catIcon = compact && cat ? (
    <span className="flex items-center" title={cat.name}>
      <CategoryIcon icon={cat.icon} color={cat.color} size={11} strokeWidth={2} />
      <span className="sr-only">{cat.name}</span>
    </span>
  ) : null
  const followUpLabel = occurrence.followUpCount > 0
    ? `${occurrence.followUpDoneCount}/${occurrence.followUpCount} related${occurrence.followUpDoneMinutes > 0 ? `, ${formatMinutes(occurrence.followUpDoneMinutes)}` : ''}`
    : null

  // A click on the row body edits. Its own controls keep their behaviour, and the modals it mounts
  // portal out of the <li> but still bubble React clicks through it, hence the `contains` check.
  function handleRowClick(e: MouseEvent<HTMLLIElement>) {
    const target = e.target as HTMLElement
    if (select) {
      if (!target.closest('button')) select.onToggle()
      return
    }
    if (!e.currentTarget.contains(target) || target.closest('button, a, input, [role="menu"]')) return
    onEdit(occurrence)
  }

  return (
    <li
      ref={drag?.ref}
      style={drag?.style}
      onClick={handleRowClick}
      className={`group relative flex cursor-pointer ${hasSteps ? 'items-start' : 'items-center'} gap-3 border-b border-border py-3 pl-5 pr-2 last:border-b-0 first:rounded-t-lg last:rounded-b-lg transition-colors ${
        select?.selected ? 'bg-primary/10' : isPending && occurrence.isOverdue && !hidePast ? 'bg-destructive/10 hover:bg-destructive/15' : gap === 'urgent' ? 'bg-warning/10 hover:bg-warning/15' : 'bg-card hover:bg-muted/40'
      } ${drag?.dragging ? 'z-10 shadow-lg' : ''}`}
    >
      {drag && (
        <button
          type="button"
          {...drag.handle}
          aria-label="Drag to reorder"
          className="absolute inset-y-0 left-0 flex w-5 cursor-grab touch-none items-center justify-center text-muted-foreground/60 transition-opacity hover:text-foreground focus-visible:opacity-100 active:cursor-grabbing [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
        >
          <GripVertical className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      )}
      {select ? (
        <button
          type="button"
          onClick={select.onToggle}
          role="checkbox"
          aria-checked={select.selected}
          aria-label={`Select ${occurrence.effectiveTitle}`}
          className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border transition-colors ${
            select.selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background'
          }`}
        >
          {select.selected && <Check className="h-3 w-3" strokeWidth={3} />}
        </button>
      ) : (
        /* Status checkbox */
        <button
          onClick={() => setStatus(isPending ? 'done' : 'pending')}
          title={isPending ? 'Mark done' : 'Mark pending'}
          aria-label={isPending ? 'Mark done' : 'Mark pending'}
          className={[
            'flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border transition-colors',
            hasSteps ? 'mt-px' : '',
            isDone
              ? 'border-primary bg-primary text-primary-foreground'
              : isSkipped
                ? 'border-dashed border-muted-foreground text-muted-foreground'
                : 'border-border bg-background hover:border-primary',
          ].join(' ')}
        >
          {isDone && <Check className="h-3 w-3" strokeWidth={3} />}
          {isSkipped && <X className="h-3 w-3" strokeWidth={3} />}
        </button>
      )}

      {/* Content */}
      <div className={`min-w-0 flex-1 ${select ? 'pointer-events-none' : ''}`} inert={select !== undefined}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={`text-sm ${!isPending ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
            {occurrence.effectiveTitle}
          </span>
          <OccurrenceTitlePills occurrence={occurrence} withinGoalId={withinGoalId} />
          {occurrence.linkedCount > 0 && (
            <button
              type="button"
              onClick={openRelated}
              className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground transition-colors hover:text-foreground"
              title={`Deadline for ${occurrence.linkedCount} ${occurrence.linkedCount === 1 ? 'session' : 'sessions'}`}
            >
              <Flag className="h-[11px] w-[11px]" strokeWidth={2.25} />
            </button>
          )}
          {occurrence.isPlanned && (
            <span className="inline-flex items-center rounded-md border border-dashed border-muted-foreground/60 px-1.5 py-0.5 text-[11px] font-medium leading-none tracking-wide text-muted-foreground">
              PLAN
            </span>
          )}
        </div>
        {(timeText || showSessions || cat || (hasSubtasks && !hasSteps) || deadline || source || followUpLabel || occurrence.tags.length > 0) && (
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            {timeText && (
              <span className="flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
                <Clock className="h-3 w-3 shrink-0" strokeWidth={2} />
                {timeText}
                {!showSessions && catIcon && <span className="ml-0.5">{catIcon}</span>}
              </span>
            )}
            {showSessions && (
              <span className="flex items-center gap-1.5">
                <SessionMarker occurrence={occurrence} gap={gap} onClick={openSessions} />
                {catIcon}
              </span>
            )}
            {!timeText && !showSessions && catIcon}
            <OccurrenceMetaPills occurrence={occurrence} hideCategory={!!withinGoalId || compact} />
            {deadline && (
              <button type="button" onClick={openRelated} className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground" title="Deadline">
                <Flag className="h-3 w-3 shrink-0" strokeWidth={2} />
                <span className="truncate">{deadline.effectiveTitle}</span>
              </button>
            )}
            {source && (
              <button type="button" onClick={openRelated} className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground" title="Related to">
                <CornerDownRight className="h-3 w-3 shrink-0" strokeWidth={2} />
                <span className="truncate">{source.effectiveTitle}</span>
              </button>
            )}
            {followUpLabel && (
              <button type="button" onClick={openRelated} className="whitespace-nowrap text-xs text-muted-foreground transition-colors hover:text-foreground" title="Related done">
                {followUpLabel}
              </button>
            )}
            {hasSubtasks && !hasSteps && (
              <button
                type="button"
                onClick={openSubtasks}
                title={stage ? `Next stage: ${stage.title}` : 'Subtasks'}
                className={`flex items-center gap-1 text-xs transition-colors hover:text-foreground ${
                  completedCount === occurrence.subtasks.length ? 'text-primary' : 'text-muted-foreground'
                }`}
              >
                <ListChecks className="h-3 w-3 shrink-0" strokeWidth={2} />
                {completedCount}/{occurrence.subtasks.length}
                {stage && (
                  <span className={`whitespace-nowrap ${stage.isMissed ? 'text-destructive' : ''}`}>
                    · {shortDate(parseDayKey(stage.dueDate!))}
                  </span>
                )}
              </button>
            )}
          </div>
        )}
        {hasSteps && (
          <ul className="mt-2 flex flex-col gap-1.5 border-l-2 border-border pl-2">
            {steps.map((step) => (
              <li key={step.id} className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={step.isDone ? 'Mark stage not done' : 'Mark stage done'}
                  disabled={toggleStage.isPending}
                  onClick={() => toggleStage.mutate({ occurrence, subtask: step })}
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
                    step.isDone ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:border-primary'
                  }`}
                >
                  {step.isDone && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                </button>
                <button type="button" onClick={openSubtasks} title="Subtasks" className="min-w-0 flex-1 truncate text-left text-sm text-foreground">
                  {step.title}
                </button>
                {stepText && <span className={`shrink-0 whitespace-nowrap text-xs ${step.isMissed ? 'text-destructive' : 'text-muted-foreground'}`}>{stepText(step)}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Actions */}
      {!select && (
        <div className={`-ml-1.5 shrink-0 ${hasSteps ? '-mt-0.5' : ''}`}>
          <ActionMenu items={menuItems} triggerClassName="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground" />
        </div>
      )}

      {dialogs}
    </li>
  )
}
