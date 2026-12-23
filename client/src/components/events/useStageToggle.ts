import { useMutation, useQueryClient } from '@tanstack/react-query'
import { occurrencesApi } from '@/lib/api'
import { invalidateOccurrences } from '@/lib/invalidate'
import { offerStageUndo } from '@/lib/hidePast'
import { toastError } from '@/store/toasts'
import type { Stage } from '@/lib/stages'

/** Ticks or unticks a stage, offering Undo on a tick. */
export function useStageToggle() {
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
