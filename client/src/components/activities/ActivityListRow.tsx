import { Archive, ArchiveRestore, Check, Copy, History, ListTodo, Pencil, Repeat, Trash2 } from 'lucide-react'
import type { Activity } from '@/lib/types'
import { GoalBadge } from '@/components/goals/GoalBadge'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { CategoryIcon } from '@/components/categories/categoryIcons'
import { repeatLabel } from '@/lib/repeat'

interface ActivityListRowProps {
  activity: Activity
  /** True while the page is in multi-select mode: the row selects instead of navigating. */
  selecting: boolean
  selected: boolean
  onToggleSelect: () => void
  onEdit: () => void
  onDuplicate: () => void
  onDelete: () => void
  onHistory: () => void
  onViewOccurrences: () => void
  onToggleArchived: () => void
  /** Hidden when the section already says it (grouping by that attribute). */
  hideCategory?: boolean
  hiddenGoalId?: string
  hiddenTagId?: string
}

export function ActivityListRow({
  activity,
  selecting,
  selected,
  onToggleSelect,
  onEdit,
  onDuplicate,
  onDelete,
  onHistory,
  onViewOccurrences,
  onToggleArchived,
  hideCategory,
  hiddenGoalId,
  hiddenTagId,
}: ActivityListRowProps) {
  const category = activity.category

  const showCategory = !hideCategory && category
  const goals = activity.goals.filter((g) => g.id !== hiddenGoalId)
  const tags = activity.tags.filter((t) => t.id !== hiddenTagId)
  const hasMeta = showCategory || goals.length > 0 || tags.length > 0 || activity.subtasks.length > 0 || activity.repeatEvery

  return (
    <li
      className={`group flex items-center gap-3 px-3 py-2.5 transition-colors ${
        selected ? 'bg-primary/10' : 'hover:bg-muted/40'
      }`}
    >
      {selecting ? (
        <button
          onClick={onToggleSelect}
          role="checkbox"
          aria-checked={selected}
          aria-label={`Select ${activity.title}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center"
        >
          <span
            className={`flex h-[18px] w-[18px] items-center justify-center rounded border transition-colors ${
              selected
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-input bg-background'
            }`}
          >
            {selected && <Check className="h-3 w-3" strokeWidth={3} />}
          </span>
        </button>
      ) : (
        /* The category's own colour, tinted: it already drives every occurrence row and calendar
           block for this activity, so the list reads in the same language as the calendar. */
        <span
          title={category?.name ?? 'No category'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted"
          style={category ? { backgroundColor: `${category.color}1f` } : undefined}
        >
          <CategoryIcon
            icon={category?.icon}
            color={category?.color ?? 'var(--color-muted-foreground)'}
            size={15}
          />
        </span>
      )}

      <button
        onClick={selecting ? onToggleSelect : onEdit}
        className="min-w-0 flex-1 text-left"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={`truncate text-sm ${activity.isArchived ? 'text-muted-foreground' : 'text-foreground'}`}>
            {activity.title}
          </span>
          {activity.shortLabel && (
            <span className="inline-flex shrink-0 items-center rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium leading-none text-muted-foreground">
              {activity.shortLabel}
            </span>
          )}
        </span>
        {hasMeta && (
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {showCategory && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <CategoryIcon
                  icon={category!.icon}
                  color={category!.color}
                  size={11}
                  strokeWidth={2}
                />
                {category!.name}
              </span>
            )}
            {activity.subtasks.length > 0 && (
              <span className="text-xs text-muted-foreground">
                {activity.subtasks.length}{' '}
                {activity.subtasks.length === 1 ? 'subtask' : 'subtasks'}
              </span>
            )}
            {activity.repeatEvery && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Repeat className="h-3 w-3 shrink-0" strokeWidth={2} />
                again after {repeatLabel(activity.repeatEvery, activity.repeatUnit)}
              </span>
            )}
            {tags.map((t) => (
              <span key={t.id} className="text-xs text-muted-foreground">
                #{t.name}
              </span>
            ))}
            {goals.map((g) => (
              <GoalBadge key={g.id} goal={g} />
            ))}
          </span>
        )}
      </button>

      {!selecting && (
        <div className="flex shrink-0 items-center gap-0.5">
          <ActionMenu
            ariaLabel={`Actions for ${activity.title}`}
            iconClassName="h-3.5 w-3.5"
            items={[
              { icon: ListTodo, label: 'View occurrences', onClick: onViewOccurrences },
              { icon: History, label: 'History', onClick: onHistory },
              { icon: Copy, label: 'Duplicate', onClick: onDuplicate },
              { icon: Pencil, label: 'Edit', onClick: onEdit },
              activity.isArchived
                ? { icon: ArchiveRestore, label: 'Unarchive', onClick: onToggleArchived }
                : { icon: Archive, label: 'Archive', onClick: onToggleArchived },
              'separator',
              { icon: Trash2, label: 'Delete', onClick: onDelete, destructive: true },
            ]}
          />
        </div>
      )}
    </li>
  )
}
