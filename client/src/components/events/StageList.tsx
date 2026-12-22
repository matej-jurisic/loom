import type { MouseEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CheckCheck, Clock, ListChecks } from 'lucide-react'
import { occurrencesApi } from '@/lib/api'
import { invalidateOccurrences } from '@/lib/invalidate'
import { offerStageUndo } from '@/lib/hidePast'
import { toastError } from '@/store/toasts'
import type { Stage } from '@/lib/stages'
import { OccurrenceMetaPills, OccurrenceTitlePills } from '@/components/events/OccurrenceListRow'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { useOccurrenceActions, type OccurrenceActionHandlers } from '@/components/events/useOccurrenceActions'

/** Stages due on one day: tick in place, tap the title to open the occurrence they belong to. */
function useStageToggle() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ occurrence, subtask }: Stage) => occurrencesApi.toggleSubtask(occurrence.id, subtask.id),
    onSuccess: (_updated, { occurrence, subtask }) => {
      invalidateOccurrences(qc)
      if (!subtask.isDone) offerStageUndo(qc, occurrence.id, subtask)
    },
    onError: (err) => toastError(err, 'Could not update the stage.'),
  })
}

/** The "..." menu of the occurrence a stage belongs to, plus completing that occurrence outright. */
function useStageMenu({ occurrence }: Stage, handlers: OccurrenceActionHandlers) {
  const { menuItems, setStatus, dialogs, openSubtasks } = useOccurrenceActions(occurrence, handlers)
  const items = occurrence.status === 'pending'
    ? [{ icon: CheckCheck, label: 'Mark occurrence done', onClick: () => setStatus('done') }, ...menuItems]
    : menuItems
  return { items, dialogs, openSubtasks }
}

const menuTriggerCls = 'rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'

export function StageList({ stages, ...handlers }: { stages: Stage[] } & OccurrenceActionHandlers) {
  return (
    <ul className="divide-y divide-border">
      {stages.map((stage) => <StageListItem key={stage.subtask.id} stage={stage} {...handlers} />)}
    </ul>
  )
}

function StageListItem({ stage, ...handlers }: { stage: Stage } & OccurrenceActionHandlers) {
  const { occurrence, subtask } = stage
  const toggle = useStageToggle()
  const menu = useStageMenu(stage, handlers)
  return (
    <li className="flex items-center gap-3 px-3 py-2.5">
      <button
        type="button"
        aria-label={subtask.isDone ? 'Mark stage not done' : 'Mark stage done'}
        disabled={toggle.isPending}
        onClick={() => toggle.mutate(stage)}
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
          subtask.isDone ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:border-primary'
        }`}
      >
        {subtask.isDone && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
      </button>
      <button type="button" onClick={() => handlers.onEdit(occurrence)} className="flex min-w-0 flex-1 items-baseline gap-1.5 text-left">
        <span className={`truncate text-sm ${subtask.isDone ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
          {subtask.title}
        </span>
        <span className="truncate text-xs text-muted-foreground">{occurrence.effectiveTitle}</span>
      </button>
      <div className="-mr-1.5 shrink-0">
        <ActionMenu items={menu.items} triggerClassName={menuTriggerCls} />
      </div>
      {menu.dialogs}
    </li>
  )
}

/** A stage as a row among occurrence rows (the Plan's Unfinished and Upcoming): same frame as `OccurrenceListRow`. */
export function StageListRow({ stage, timeText, compact, ...handlers }: { stage: Stage; timeText?: string; compact?: boolean } & OccurrenceActionHandlers) {
  const { occurrence, subtask } = stage
  const toggle = useStageToggle()
  const menu = useStageMenu(stage, handlers)

  // Same guard as `OccurrenceListRow`: the menu's dialogs portal out but still bubble React clicks.
  function handleRowClick(e: MouseEvent<HTMLLIElement>) {
    const target = e.target as HTMLElement
    if (!e.currentTarget.contains(target) || target.closest('button, a, input, [role="menu"]')) return
    handlers.onEdit(occurrence)
  }

  return (
    <li
      onClick={handleRowClick}
      className="flex cursor-pointer items-center gap-3 border-b border-border bg-card py-3 pl-5 pr-2 transition-colors last:border-b-0 first:rounded-t-lg last:rounded-b-lg hover:bg-muted/40"
    >
      <button
        type="button"
        aria-label={subtask.isDone ? 'Mark stage not done' : 'Mark stage done'}
        disabled={toggle.isPending}
        onClick={() => toggle.mutate(stage)}
        className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
          subtask.isDone ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:border-primary'
        }`}
      >
        {subtask.isDone && <Check className="h-3 w-3" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={`text-sm ${subtask.isDone ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{subtask.title}</span>
          <OccurrenceTitlePills occurrence={occurrence} />
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {timeText && (
            <span className="flex items-center gap-1 whitespace-nowrap">
              <Clock className="h-3 w-3 shrink-0" strokeWidth={2} />
              {timeText}
            </span>
          )}
          <button type="button" onClick={menu.openSubtasks} title="Subtasks" className="flex min-w-0 items-center gap-1 transition-colors hover:text-foreground">
            <ListChecks className="h-3 w-3 shrink-0" strokeWidth={2} />
            <span className="truncate">{occurrence.effectiveTitle}</span>
          </button>
          <OccurrenceMetaPills occurrence={occurrence} compact={compact} />
        </div>
      </div>
      <div className="-ml-1.5 shrink-0">
        <ActionMenu items={menu.items} triggerClassName={menuTriggerCls} />
      </div>
      {menu.dialogs}
    </li>
  )
}
