import type { Occurrence } from './types'
import { isDue } from './calendarLayout'

export const SESSION_GAP_DAYS = 14
const WARN_DAYS = 7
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
  return tracksSessions(o) && o.linkedDoneCount === 0 && o.nextLinkedAt === null
}

export function sessionGap(o: Occurrence, daysLeft: number): SessionGap | null {
  if (!hasSessionGap(o)) return null
  if (daysLeft <= URGENT_DAYS) return 'urgent'
  return daysLeft <= WARN_DAYS ? 'warn' : 'quiet'
}
