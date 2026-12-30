import { useState, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { DatePicker } from '@/components/ui/DateTimePicker'
import { occurrencesApi } from '@/lib/api'
import type { Occurrence } from '@/lib/types'
import { invalidateOccurrences } from '@/lib/invalidate'
import { offerStatusUndo } from '@/lib/hidePast'

function formatDateInput(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`
}

function defaultDate(occurrence: Occurrence): string {
  const ref = occurrence.startAt ?? occurrence.endAt
  const base = ref ? new Date(ref) : new Date()
  base.setDate(base.getDate() + 1)
  return formatDateInput(base)
}

function shiftToDate(iso: string, newDateStr: string): string {
  const d = new Date(iso)
  const target = new Date(newDateStr + 'T00:00:00')
  d.setFullYear(target.getFullYear(), target.getMonth(), target.getDate())
  return d.toISOString()
}

interface SkipRescheduleModalProps {
  open: boolean
  onClose: () => void
  occurrence: Occurrence | null
  onDone: () => void
}

export function SkipRescheduleModal({ open, onClose, occurrence, onDone }: SkipRescheduleModalProps) {
  const qc = useQueryClient()
  const [date, setDate] = useState(() => (occurrence ? defaultDate(occurrence) : ''))

  useEffect(() => {
    if (occurrence) setDate(defaultDate(occurrence))
  }, [occurrence?.id])

  const mutation = useMutation({
    mutationFn: async (reschedule: boolean) => {
      await occurrencesApi.setStatus(occurrence!.id, 'skipped')
      if (reschedule && date) {
        const o = occurrence!
        await occurrencesApi.create({
          activityId: o.activityId,
          title: o.title,
          startAt: o.startAt ? shiftToDate(o.startAt, date) : null,
          endAt: o.endAt ? shiftToDate(o.endAt, date) : null,
          isAllDay: o.isAllDay,
          isPlanned: o.isPlanned,
          deadlineOccurrenceId: o.deadline?.status === 'pending' ? o.deadline.id : null,
          sourceOccurrenceId: o.sourceOccurrenceId,
          goalIds: o.goals.map((g) => g.id),
          tagIds: o.tags.map((t) => t.id),
        })
      }
    },
    onSuccess: (_data, reschedule) => {
      invalidateOccurrences(qc)
      // Undoing only the skip would leave the rescheduled copy behind.
      if (!reschedule) offerStatusUndo(qc, occurrence!, 'skipped')
      onDone()
    },
  })

  if (!occurrence) return null
  // An archived activity takes no new occurrences, so there is nothing to reschedule onto.
  const canReschedule = !occurrence.activity.isArchived

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Skip occurrence"
      footer={
        <>
          <Button
            variant="outline"
            onClick={() => mutation.mutate(false)}
            loading={mutation.isPending && mutation.variables === false}
            disabled={mutation.isPending}
          >
            Skip only
          </Button>
          {canReschedule && (
            <Button
              variant="outline"
              onClick={() => mutation.mutate(true)}
              loading={mutation.isPending && mutation.variables === true}
              disabled={mutation.isPending || !date}
            >
              Skip & reschedule
            </Button>
          )}
        </>
      }
    >
      {canReschedule && <div className="flex flex-col gap-1.5">
        <label className="text-xs font-medium text-muted-foreground">Reschedule to</label>
        <DatePicker value={date} onChange={setDate} aria-label="Reschedule to" />
      </div>}
    </Modal>
  )
}
