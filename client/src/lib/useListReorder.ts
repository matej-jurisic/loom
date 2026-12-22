import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core'
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { listsApi } from '@/lib/api'
import { invalidateLists } from '@/lib/invalidate'
import { toastError } from '@/store/toasts'
import type { OccurrenceList } from '@/lib/types'

const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 })
const modifiers = [verticalOnly]

/** Drag-to-reorder for the saved lists: spread the result onto a `DndContext`. */
export function useListReorder(lists: OccurrenceList[]) {
  const qc = useQueryClient()

  const mutation = useMutation({
    mutationFn: (ids: string[]) => listsApi.reorder(ids),
    // Optimistic: the row stays where it was dropped instead of jumping back until the refetch.
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: ['lists'] })
      const snapshot = qc.getQueryData<OccurrenceList[]>(['lists'])
      if (snapshot) {
        const byId = new Map(snapshot.map((l) => [l.id, l]))
        qc.setQueryData(['lists'], ids.map((id) => byId.get(id)).filter((l) => l !== undefined))
      }
      return { snapshot }
    },
    onError: (err, _ids, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(['lists'], ctx.snapshot)
      toastError(err, 'Could not save the order.')
    },
    onSettled: () => invalidateLists(qc),
  })

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    const ids = lists.map((l) => l.id)
    const from = ids.indexOf(String(active.id))
    const to = ids.indexOf(String(over.id))
    if (from < 0 || to < 0) return
    mutation.mutate(arrayMove(ids, from, to))
  }

  return { sensors, onDragEnd, modifiers, collisionDetection: closestCenter }
}
