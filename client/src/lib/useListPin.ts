import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pin, PinOff } from 'lucide-react'
import type { ActionMenuItem } from '@/components/ui/ActionMenu'
import { listsApi } from '@/lib/api'
import { invalidateLists } from '@/lib/invalidate'
import type { OccurrenceList } from '@/lib/types'
import { toastError } from '@/store/toasts'

/** The menu item that pins a list to the calendar's month view, or unpins it. */
export function useListPin(): (l: OccurrenceList) => ActionMenuItem {
  const qc = useQueryClient()
  const mutation = useMutation({
    mutationFn: (l: OccurrenceList) => listsApi.setPinned(l.id, !l.isPinned),
    onSuccess: () => invalidateLists(qc),
    onError: (err) => toastError(err, 'Could not change the pin.'),
  })
  return (l) => ({
    icon: l.isPinned ? PinOff : Pin,
    label: l.isPinned ? 'Unpin from month view' : 'Pin to month view',
    onClick: () => mutation.mutate(l),
  })
}
