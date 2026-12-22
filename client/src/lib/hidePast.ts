import { useEffect, useState } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { create } from 'zustand'
import { occurrencesApi } from './api'
import { eodMs, sod } from './calendarDates'
import { invalidateOccurrences } from './invalidate'
import { toastError, useToastStore } from '@/store/toasts'
import type { Occurrence } from './types'

const KEY = 'loom-hide-past'

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/** The "Hide the past" setting, per device. It only changes what the Plan and the calendar draw. */
export const useHidePastStore = create<{ on: boolean; setOn: (on: boolean) => void }>((set) => ({
  on: load(),
  setOn: (on) => {
    set({ on })
    try {
      if (on) localStorage.setItem(KEY, '1')
      else localStorage.removeItem(KEY)
    } catch {
      // Just isn't remembered.
    }
  },
}))

export function useHidePast(): boolean {
  return useHidePastStore((s) => s.on)
}

/** The current time, refreshed every minute while `enabled`. */
export function useMinuteClock(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!enabled) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [enabled])
  return now
}

/**
 * Its time has run out: the end (else the start) has gone by, or for an all-day one its last day.
 * Unlike the server's `isBehind` this is to the minute, and something still running has not passed.
 */
export function hasPassed(o: Occurrence, nowMs: number, todayMs: number): boolean {
  if (o.isAllDay && o.startAt) {
    const end = o.endAt ? new Date(o.endAt).getTime() : eodMs(sod(new Date(o.startAt)).getTime())
    return end <= todayMs
  }
  const ref = o.endAt ?? o.startAt
  return ref !== null && new Date(ref).getTime() <= nowMs
}

/** What is left to show on its own date while the past is hidden. */
export function isAhead(o: Occurrence, nowMs: number, todayMs: number): boolean {
  return o.status === 'pending' && !hasPassed(o, nowMs, todayMs)
}

/** Unfinished and past its time: listed with the Floating ones, without its date, while the past is hidden. */
export function isLapsed(o: Occurrence, nowMs: number, todayMs: number): boolean {
  return o.status === 'pending' && o.activity.showAsOverdue && hasPassed(o, nowMs, todayMs)
}

function offerUndo(qc: QueryClient, message: string, undo: () => Promise<unknown>) {
  // Only the Plan and the calendar drop finished things; elsewhere the row stays and can be unticked.
  if (!useHidePastStore.getState().on || !/^\/(plan|calendar)\b/.test(window.location.pathname)) return
  useToastStore.getState().push(message, 'success', {
    action: {
      label: 'Undo',
      onClick: () => {
        undo()
          .catch((err) => toastError(err, 'Could not undo.'))
          .finally(() => invalidateOccurrences(qc))
      },
    },
  })
}

/** After marking an occurrence done or skipped, which takes it off the page while the past is hidden. */
export function offerStatusUndo(qc: QueryClient, o: Occurrence, status: 'done' | 'skipped') {
  offerUndo(qc, `${o.effectiveTitle} ${status}.`, () => occurrencesApi.setStatus(o.id, 'pending'))
}

/** The same for a stage that was just ticked. */
export function offerStageUndo(qc: QueryClient, occurrenceId: string, stage: { id: string; title: string }) {
  offerUndo(qc, `${stage.title} done.`, () => occurrencesApi.toggleSubtask(occurrenceId, stage.id))
}
