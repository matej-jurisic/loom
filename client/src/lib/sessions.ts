import type { Occurrence } from './types'
import { isDue } from './calendarLayout'

export const SESSION_GAP_DAYS = 14
const URGENT_DAYS = 3

export type SessionGap = 'quiet' | 'warn' | 'urgent'

export function tracksSessions(o: Occurrence): boolean {
  return o.status === 'pending'
    && isDue(o)
    && !(o.isPlanned && o.isAllDay)
    && !o.deadlineOccurrenceId
    && !o.activity.noSessionsNeeded
}

export function hasSessionGap(o: Occurrence): boolean {
  return tracksSessions(o) && !o.linkedDoneRecently && o.nextLinkedAt === null
}

/** `leadDays` is how far ahead the deadline shows on the Plan (`planRowLead`); null is no limit. */
export function sessionGap(o: Occurrence, daysLeft: number, leadDays: number | null): SessionGap | null {
  if (!hasSessionGap(o)) return null
  if (daysLeft <= URGENT_DAYS) return 'urgent'
  return leadDays === null || daysLeft <= leadDays ? 'warn' : 'quiet'
}
