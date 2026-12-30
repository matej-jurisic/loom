import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { activitiesApi, goalsApi, occurrencesApi, tagsApi, type BulkSetEdit } from '@/lib/api'
import { invalidateOccurrenceGoals } from '@/lib/invalidate'
import { pickableGoals } from '@/lib/goals'
import type { Occurrence } from '@/lib/types'
import { toastError } from '@/store/toasts'
import { GoalPicker } from '@/components/goals/GoalPicker'
import { TagPicker } from '@/components/tags/TagPicker'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Select } from '@/components/ui/Select'

const KEEP = ''
type Mode = typeof KEEP | BulkSetEdit['mode']

const MODE_OPTIONS = [
  { value: KEEP, label: 'Keep current' },
  { value: 'add', label: 'Add' },
  { value: 'remove', label: 'Remove' },
  { value: 'replace', label: 'Replace with' },
]

const toEdit = (mode: Mode, ids: string[]): BulkSetEdit | undefined =>
  mode !== KEEP && ids.length > 0 ? { mode, ids } : undefined

interface BulkEditModalProps {
  onClose: () => void
  occurrences: Occurrence[]
  onApplied: () => void
}

/** Mounted only while open, so every opening starts from "Keep current". */
export function BulkEditModal({ onClose, occurrences, onApplied }: BulkEditModalProps) {
  const qc = useQueryClient()
  const [activityId, setActivityId] = useState(KEEP)
  const [goalMode, setGoalMode] = useState<Mode>(KEEP)
  const [goalIds, setGoalIds] = useState<string[]>([])
  const [tagMode, setTagMode] = useState<Mode>(KEEP)
  const [tagIds, setTagIds] = useState<string[]>([])

  const { data: activities = [] } = useQuery({ queryKey: ['activities'], queryFn: () => activitiesApi.list() })
  const { data: goals = [] } = useQuery({ queryKey: ['goals'], queryFn: () => goalsApi.list() })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: tagsApi.list })

  const goalEdit = toEdit(goalMode, goalIds)
  const tagEdit = toEdit(tagMode, tagIds)
  // A mode with nothing picked is an unfinished edit, not one to skip silently.
  const unfinished = (goalMode !== KEEP && !goalEdit) || (tagMode !== KEEP && !tagEdit)
  const dirty = activityId !== KEEP || goalEdit !== undefined || tagEdit !== undefined

  const mutation = useMutation({
    mutationFn: () =>
      occurrencesApi.bulkEdit({
        occurrenceIds: occurrences.map((o) => o.id),
        activityId: activityId || undefined,
        goals: goalEdit,
        tags: tagEdit,
      }),
    onSuccess: () => {
      invalidateOccurrenceGoals(qc)
      onApplied()
      onClose()
    },
    onError: (err) => toastError(err, 'Could not update the selected occurrences.'),
  })

  const activityOptions = [
    { value: KEEP, label: 'Keep current' },
    ...activities
      .filter((a) => !a.isArchived)
      .sort((a, b) => b.recentOccurrenceCount - a.recentOccurrenceCount || a.title.localeCompare(b.title))
      .map((a) => ({ value: a.id, label: a.title, sublabel: a.goals.map((g) => g.title).join(', ') || undefined })),
  ]
  const goalOptions = pickableGoals(goals, occurrences.flatMap((o) => o.goals.map((g) => g.id)))
  const usedTagIds = new Set([...occurrences.flatMap((o) => o.tags.map((t) => t.id)), ...tagIds])

  return (
    <Modal
      open
      onClose={onClose}
      title={`Edit ${occurrences.length} ${occurrences.length === 1 ? 'occurrence' : 'occurrences'}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button onClick={() => mutation.mutate()} loading={mutation.isPending} disabled={!dirty || unfinished}>
            Apply
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-foreground">Activity</label>
        <Select value={activityId} onChange={setActivityId} options={activityOptions} />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-foreground">Goals</label>
        <Select value={goalMode} onChange={(v) => setGoalMode(v as Mode)} options={MODE_OPTIONS} />
        {goalMode !== KEEP && <GoalPicker goals={goalOptions} value={goalIds} onChange={setGoalIds} />}
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-foreground">Tags</label>
        <Select value={tagMode} onChange={(v) => setTagMode(v as Mode)} options={MODE_OPTIONS} />
        {tagMode !== KEEP && (
          <TagPicker tags={tags.filter((t) => usedTagIds.has(t.id))} allTags={tags} value={tagIds} onChange={setTagIds} />
        )}
      </div>
    </Modal>
  )
}
