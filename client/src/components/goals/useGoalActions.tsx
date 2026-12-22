import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Layers, ListTodo, Trash2 } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/ActionMenu'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { goalsApi, ApiError } from '@/lib/api'
import { STATUS_TRANSITIONS, TRACK_TRANSITIONS } from '@/lib/goals'
import { invalidateGoals } from '@/lib/invalidate'
import { toastError } from '@/store/toasts'
import type { Goal, GoalStatus } from '@/lib/types'

/** A goal's menu, status changes and delete dialog. `extra` goes between the links and the status moves. */
export function useGoalActions(goal: Goal, extra: ActionMenuEntry[] = []): {
  menuItems: ActionMenuEntry[]
  isPending: boolean
  statusError: string
  dialog: ReactNode
} {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [statusError, setStatusError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const transitions = (goal.kind === 'track' ? TRACK_TRANSITIONS : STATUS_TRANSITIONS)[goal.status]

  const deleteMutation = useMutation({
    mutationFn: () => goalsApi.delete(goal.id),
    onSuccess: () => {
      setConfirmDelete(false)
      invalidateGoals(qc)
    },
    onError: (err) => toastError(err, 'Could not delete the goal.'),
  })

  const statusMutation = useMutation({
    mutationFn: (status: GoalStatus) => goalsApi.setStatus(goal.id, status),
    onSuccess: () => {
      setStatusError('')
      invalidateGoals(qc)
    },
    onError: (err) => setStatusError(err instanceof ApiError ? err.message : 'Something went wrong.'),
  })

  return {
    menuItems: [
      { icon: Layers, label: 'View activities', onClick: () => navigate(`/activities?goal=${goal.id}`) },
      { icon: ListTodo, label: 'View occurrences', onClick: () => navigate(`/occurrences/all?goal=${goal.id}`) },
      ...extra,
      'separator',
      ...transitions.map((t): ActionMenuEntry => ({ label: t.label, onClick: () => statusMutation.mutate(t.value) })),
      'separator',
      { icon: Trash2, label: 'Delete', onClick: () => setConfirmDelete(true), destructive: true },
    ],
    isPending: statusMutation.isPending,
    statusError,
    dialog: (
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
        title="Delete goal?"
        message={`"${goal.title}" will be permanently deleted. Linked activities and occurrences will be kept without a goal.`}
      />
    ),
  }
}
