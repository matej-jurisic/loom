import { OccurrenceHistoryModal } from '@/components/events/OccurrenceHistoryModal'
import { GoalBadge } from '@/components/goals/GoalBadge'
import { CategoryIcon } from '@/components/categories/categoryIcons'
import { occurrencesApi } from '@/lib/api'
import type { Activity, Goal } from '@/lib/types'

export function ActivityHistoryModal({
  open,
  activity,
  goal,
  onClose,
}: {
  open: boolean
  activity: Activity | null
  /** Narrows the history to the activity's occurrences for this goal. */
  goal?: Goal
  onClose: () => void
}) {
  if (!activity) return null
  return (
    <OccurrenceHistoryModal
      open={open}
      title={activity.title}
      queryKey={goal ? ['events', 'activity', activity.id, 'goal', goal.id] : ['events', 'activity', activity.id]}
      queryFn={() => occurrencesApi.list({ activityId: activity.id, goalId: goal?.id })}
      color={activity.category?.color}
      onClose={onClose}
      meta={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
          {activity.category && (
            <span className="flex items-center gap-1.5">
              <CategoryIcon icon={activity.category.icon} color={activity.category.color} size={12} strokeWidth={2} />
              {activity.category.name}
            </span>
          )}
          {(goal ? [goal] : activity.goals).map((g) => (
            <GoalBadge key={g.id} goal={g} />
          ))}
        </div>
      }
    />
  )
}
