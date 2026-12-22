import { useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { X, Pencil, Trash2, CalendarPlus, Copy, History, ListChecks, Layers, ListPlus, Link2, ListTodo, Archive, ArchiveRestore } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { occurrencesApi } from '@/lib/api'
import { toastError } from '@/store/toasts'
import type { Activity, Occurrence, OccurrenceRef, EventStatus } from '@/lib/types'
import type { ActionMenuEntry } from '@/components/ui/ActionMenu'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { OccurrenceSubtasksModal } from '@/components/events/OccurrenceSubtasksModal'
import { SkipRescheduleModal } from '@/components/events/SkipRescheduleModal'
import { ActivityHistoryModal } from '@/components/activities/ActivityHistoryModal'
import { RelatedOccurrencesModal } from '@/components/events/RelatedOccurrencesModal'
import { EventModal } from '@/components/events/EventModal'
import { invalidateOccurrences } from '@/lib/invalidate'
import { askToRepeat, hideOccurrence, repeatsOnDone } from '@/lib/repeat'
import { offerStatusUndo } from '@/lib/hidePast'
import { hasRelated } from '@/lib/occurrenceView'

export interface OccurrenceActionHandlers {
  onEdit: (o: Occurrence) => void
  onSchedule?: (o: Occurrence) => void
  onDuplicate?: (o: Occurrence) => void
  onEditActivity?: (a: Activity) => void
  /** Called with the occurrence to follow up on: this one, or its own source when it is a follow-up. */
  onAddFollowUp?: (source: OccurrenceRef) => void
}

/**
 * An occurrence's row actions: the status mutation, the "..." menu entries, and the dialogs they open.
 * Shared by `OccurrenceListRow` and the stage rows, which act on the occurrence a stage belongs to.
 * Render `dialogs` inside the row.
 */
export function useOccurrenceActions(occurrence: Occurrence, handlers: OccurrenceActionHandlers) {
  const { onEdit, onSchedule, onDuplicate, onEditActivity, onAddFollowUp } = handlers
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [subtasksOpen, setSubtasksOpen] = useState(false)
  const [skipOpen, setSkipOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [relatedOpen, setRelatedOpen] = useState(false)
  const [addSessionOpen, setAddSessionOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const isPending = occurrence.status === 'pending'
  const hasSubtasks = occurrence.subtasks.length > 0

  const statusMutation = useMutation({
    mutationFn: (status: EventStatus) => occurrencesApi.setStatus(occurrence.id, status),
    // Optimistic: flip the row in every occurrence list immediately, roll back on error.
    onMutate: async (status) => {
      await qc.cancelQueries({ queryKey: ['events'] })
      const snapshots = qc.getQueriesData<Occurrence[]>({ queryKey: ['events'] })
      // Not every ['events'] entry is an occurrence array (e.g. the subtask-apply count).
      qc.setQueriesData<Occurrence[]>({ queryKey: ['events'] }, (old) =>
        Array.isArray(old)
          ? old.map((o) =>
              o.id === occurrence.id
                ? { ...o, status, isOverdue: status === 'pending' ? o.isOverdue : false, isBehind: status === 'pending' ? o.isBehind : false }
                : o,
            )
          : old,
      )
      return { snapshots, source: occurrence }
    },
    onError: (err, _status, ctx) => {
      ctx?.snapshots.forEach(([key, data]) => qc.setQueryData(key, data))
      toastError(err, 'Could not update the status.')
    },
    onSuccess: (_updated, status, ctx) => {
      if (status === 'pending') return
      offerStatusUndo(qc, ctx.source, status)
      askToRepeat(ctx.source, status)
    },
    onSettled: () => {
      invalidateOccurrences(qc)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => occurrencesApi.delete(occurrence.id),
    onSuccess: () => {
      setConfirmDelete(false)
      hideOccurrence(qc, occurrence.id)
      invalidateOccurrences(qc)
    },
    onError: (err) => toastError(err, 'Could not delete the occurrence.'),
  })

  const archiveMutation = useMutation({
    mutationFn: (isArchived: boolean) => occurrencesApi.patch(occurrence.id, { isArchived }),
    onSettled: () => invalidateOccurrences(qc),
    onError: (err) => toastError(err, 'Could not update the occurrence.'),
  })
  const isArchivable = isPending && !occurrence.startAt && !occurrence.endAt && !occurrence.isAllDay
    && !occurrence.isPlanned && !occurrence.isNoDate

  // A repeating one is deleted once the repeat prompt is answered.
  function confirmDeleteNow() {
    if (askToRepeat(occurrence, 'delete')) {
      setConfirmDelete(false)
      hideOccurrence(qc, occurrence.id)
    } else deleteMutation.mutate()
  }

  // A repeating one skips straight away; the repeat prompt then offers its next date.
  function skip() {
    if (repeatsOnDone(occurrence)) statusMutation.mutate('skipped')
    else setSkipOpen(true)
  }

  const menuItems: ActionMenuEntry[] = [
    ...(hasSubtasks
      ? [{ icon: ListChecks, label: 'Subtasks', onClick: () => setSubtasksOpen(true) }]
      : []),
    ...(isPending ? [{ icon: X, label: 'Skip', onClick: skip }] : []),
    ...(isPending && !occurrence.startAt && onSchedule
      ? [{ icon: CalendarPlus, label: 'Schedule', onClick: () => onSchedule(occurrence) }]
      : []),
    ...(isArchivable
      ? [occurrence.isArchived
          ? { icon: ArchiveRestore, label: 'Unarchive', onClick: () => archiveMutation.mutate(false) }
          : { icon: Archive, label: 'Archive', onClick: () => archiveMutation.mutate(true) }]
      : []),
    { icon: ListTodo, label: 'View occurrences', onClick: () => navigate(`/occurrences/all?activity=${occurrence.activityId}`) },
    { icon: History, label: 'History', onClick: () => setHistoryOpen(true) },
    ...(hasRelated(occurrence) ? [{ icon: Link2, label: 'See related', onClick: () => setRelatedOpen(true) }] : []),
    ...(onDuplicate && !occurrence.activity.isArchived ? [{ icon: Copy, label: 'Duplicate', onClick: () => onDuplicate(occurrence) }] : []),
    ...(onAddFollowUp ? [{ icon: ListPlus, label: 'Add related', onClick: () => onAddFollowUp(occurrence.source ?? occurrence) }] : []),
    { icon: Pencil, label: 'Edit', onClick: () => onEdit(occurrence) },
    ...(onEditActivity && occurrence.activity.kind === 'activity'
      ? [{ icon: Layers, label: 'Edit activity', onClick: () => onEditActivity(occurrence.activity) }]
      : []),
    'separator',
    { icon: Trash2, label: 'Delete', onClick: () => setConfirmDelete(true), destructive: true },
  ]

  const dialogs: ReactNode = (
    <>
      {hasSubtasks && subtasksOpen && (
        <OccurrenceSubtasksModal
          open={subtasksOpen}
          onClose={() => setSubtasksOpen(false)}
          occurrence={occurrence}
        />
      )}
      {/* Mounted only while open: the modal fetches this activity's whole history, and a plan day can
          hold dozens of rows. */}
      {historyOpen && (
        <ActivityHistoryModal
          open={historyOpen}
          activity={occurrence.activity}
          onClose={() => setHistoryOpen(false)}
        />
      )}
      {relatedOpen && (
        <RelatedOccurrencesModal
          open={relatedOpen}
          occurrence={occurrence}
          onClose={() => setRelatedOpen(false)}
        />
      )}
      {addSessionOpen && (
        <EventModal open={addSessionOpen} onClose={() => setAddSessionOpen(false)} deadlineFor={occurrence} />
      )}
      <SkipRescheduleModal
        open={skipOpen}
        onClose={() => setSkipOpen(false)}
        occurrence={occurrence}
        onDone={() => setSkipOpen(false)}
      />
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={confirmDeleteNow}
        loading={deleteMutation.isPending}
        title="Delete occurrence?"
        message={`"${occurrence.effectiveTitle}" will be permanently deleted.`}
      />
    </>
  )

  return {
    menuItems,
    setStatus: statusMutation.mutate,
    dialogs,
    openSubtasks: () => setSubtasksOpen(true),
    openRelated: () => setRelatedOpen(true),
    openSessions: () => (occurrence.linkedCount > 0 ? setRelatedOpen(true) : setAddSessionOpen(true)),
  }
}
