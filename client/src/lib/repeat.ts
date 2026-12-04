import type { QueryClient } from '@tanstack/react-query'
import { ApiError, occurrencesApi } from '@/lib/api'
import { invalidateOccurrences } from '@/lib/invalidate'
import { toastError, useToastStore } from '@/store/toasts'
import type { Occurrence, RepeatUnit } from '@/lib/types'
import { weekdayDate } from './dates'
import { useRepeatPrompt, type RepeatPromptRequest } from '@/store/repeatPrompt'

/** Mirrors RepeatMath.MaxEvery on the server. */
export const MAX_REPEAT_EVERY: Record<RepeatUnit, number> = { day: 365, week: 52, month: 24, year: 10 }

export const REPEAT_UNITS: RepeatUnit[] = ['day', 'week', 'month', 'year']

export function unitLabel(count: number, unit: RepeatUnit): string {
  return count === 1 ? unit : `${unit}s`
}

export function repeatLabel(every: number, unit: RepeatUnit): string {
  return `${every} ${unitLabel(every, unit)}`
}

export function parseRepeatEvery(input: string, unit: RepeatUnit): number | null | undefined {
  const text = input.trim()
  if (!text) return null
  if (!/^\d+$/.test(text)) return undefined
  const every = Number(text)
  return every >= 1 && every <= MAX_REPEAT_EVERY[unit] ? every : undefined
}

/** `steps * every` units after `from`, clamping a month-end day the way DateOnly.AddMonths does. */
export function stepDate(from: Date, steps: number, every: number, unit: RepeatUnit): Date {
  const y = from.getFullYear()
  const m = from.getMonth()
  const d = from.getDate()
  if (unit === 'day' || unit === 'week') return new Date(y, m, d + steps * every * (unit === 'week' ? 7 : 1))
  const months = steps * every * (unit === 'year' ? 12 : 1)
  const lastDay = new Date(y, m + months + 1, 0).getDate()
  return new Date(y, m + months, Math.min(d, lastDay))
}

/** Mirrors RepeatMath.Next: the first step after today, at least one step from the occurrence's day. */
export function nextRepeatDate(from: Date | null, every: number, unit: RepeatUnit, today: Date): Date {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  if (!from) return stepDate(start, 1, every, unit)
  const origin = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  let steps = 1
  while (stepDate(origin, steps, every, unit) <= start) steps++
  return stepDate(origin, steps, every, unit)
}

export function formatDay(date: Date): string {
  return weekdayDate(date)
}

export function repeatsOnDone(occurrence: Occurrence): boolean {
  return occurrence.activity.kind === 'activity' && !occurrence.activity.isArchived && !!occurrence.activity.repeatEvery
}

export function nextRepeatFor(occurrence: Occurrence): Date | null {
  const { repeatEvery, repeatUnit } = occurrence.activity
  if (!repeatsOnDone(occurrence) || !repeatEvery) return null
  const at = occurrence.startAt ?? occurrence.endAt
  return nextRepeatDate(at ? new Date(at) : null, repeatEvery, repeatUnit, new Date())
}

function toastAdded(qc: QueryClient, created: Occurrence) {
  const at = created.startAt ?? created.endAt
  useToastStore.getState().push(at ? `Next one added for ${formatDay(new Date(at))}.` : 'Next one added.', 'success', {
    action: {
      label: 'Undo',
      onClick: () => {
        occurrencesApi
          .delete(created.id)
          .then(() => invalidateOccurrences(qc))
          .catch((err) => toastError(err, 'Could not remove the next occurrence.'))
      },
    },
  })
}

export function addNextOccurrence(qc: QueryClient, source: Occurrence) {
  if (!repeatsOnDone(source)) return
  occurrencesApi
    .repeat(source.id, source.isPlanned)
    .then((created) => {
      invalidateOccurrences(qc)
      toastAdded(qc, created)
    })
    .catch((err) => {
      if (err instanceof ApiError && err.status === 409) return
      toastError(err, 'Could not add the next occurrence.')
    })
}

/** Deletes an occurrence, first adding its next repeat when `again`. */
export function deleteOccurrence(qc: QueryClient, occurrence: Occurrence, again: boolean): Promise<void> {
  return occurrencesApi
    .delete(occurrence.id, again)
    .then((created) => {
      invalidateOccurrences(qc)
      if (created) toastAdded(qc, created)
    })
    .catch((err) => {
      invalidateOccurrences(qc)
      toastError(err, 'Could not delete the occurrence.')
    })
}

/** Hides a deleted occurrence from every list before the server has removed it. */
export function hideOccurrence(qc: QueryClient, id: string) {
  qc.setQueriesData<Occurrence[]>({ queryKey: ['events'] }, (old) =>
    Array.isArray(old) ? old.filter((o) => o.id !== id) : old,
  )
}

/**
 * Asks whether to add the next one after a done, skip or delete of a repeating occurrence.
 * Returns false when the occurrence doesn't repeat; the caller then carries on as normal.
 */
export function askToRepeat(occurrence: Occurrence, action: RepeatPromptRequest['action']): boolean {
  const next = nextRepeatFor(occurrence)
  if (!next) return false
  useRepeatPrompt.getState().ask({ occurrence, next, action })
  return true
}
