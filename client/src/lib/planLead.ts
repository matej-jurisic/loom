import type { Occurrence, OccurrenceSubtask } from './types'
import { isDue } from './calendarLayout'
import { sod } from './calendarDates'
import { dayKey, parseDayKey } from './dates'
import { hasSessionGap, SESSION_GAP_DAYS } from './sessions'

export const MAX_PLAN_LEAD_DAYS = 365

/** Empty is null (inherit); anything but a whole number 0-365 is undefined (invalid). */
export function parsePlanLeadDays(text: string): number | null | undefined {
  const t = text.trim()
  if (t === '') return null
  if (!/^\d+$/.test(t)) return undefined
  const n = Number(t)
  return n <= MAX_PLAN_LEAD_DAYS ? n : undefined
}

/**
 * How many days before its date an occurrence shows in the Plan's Upcoming: the occurrence's own,
 * else its activity's. Only a deadline falls back to the Deadlines ahead setting; anything else with
 * neither set is 'off'. Null means no limit.
 */
export function effectivePlanLeadDays(o: Occurrence, settingDays: number | null): number | null | 'off' {
  const own = o.planLeadDays ?? o.activity.planLeadDays
  if (own !== null) return own
  return isDue(o) ? settingDays : 'off'
}

/** A row in the Plan's Upcoming; `step` is the stage listed inside it. */
export interface UpcomingEntry {
  occurrence: Occurrence
  step: OccurrenceSubtask | null
}

/**
 * The unticked stages, missed or not, earliest first. With the past hidden, missed ones are passed
 * over (they wait in Floating).
 */
export function upcomingSteps(o: Occurrence, hidePast = false): OccurrenceSubtask[] {
  return o.subtasks
    .filter((s) => !s.isDone && s.dueDate && !(hidePast && s.isMissed))
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
}

/** The one step an Upcoming row lists on the Plan. */
export function upcomingStep(o: Occurrence, hidePast = false): OccurrenceSubtask | null {
  return upcomingSteps(o, hidePast)[0] ?? null
}

/**
 * The lead a Plan row goes by. A missed step, or one within its own lead time (else the occurrence's),
 * brings the row in whatever its date, so no limit; a deadline with no sessions and no lead of its own gets at least
 * two weeks.
 */
export function planRowLead(o: Occurrence, settingDays: number | null, today: Date, hidePast = false): number | null | 'off' {
  const lead = effectivePlanLeadDays(o, settingDays)
  const step = upcomingStep(o, hidePast)
  if (step?.isMissed) return null
  if (lead === 'off') return 'off'
  const stepLead = step?.planLeadDays ?? lead
  if (step && (stepLead === null || dayDiff(parseDayKey(step.dueDate!), today) <= stepLead)) return null
  const inherited = o.planLeadDays === null && o.activity.planLeadDays === null
  return lead !== null && inherited && hasSessionGap(o) ? Math.max(lead, SESSION_GAP_DAYS) : lead
}

const dayDiff = (date: Date, today: Date) => Math.round((sod(date).getTime() - today.getTime()) / 86_400_000)

/**
 * The Upcoming rows for pending dated occurrences from today on. An occurrence shows once it, or its
 * next step, is within its lead time, or has a missed step. Otherwise non-deadlines on the viewed day
 * are left to the agenda, and a step on it to the Stages section. `today` and `viewed` are local midnights.
 */
export function upcomingEntries(occurrences: Occurrence[], settingDays: number | null, today: Date, viewed: Date, hidePast = false): UpcomingEntry[] {
  const viewedKey = dayKey(viewed)
  const out: (UpcomingEntry & { at: number })[] = []
  for (const o of occurrences) {
    const lead = planRowLead(o, settingDays, today, hidePast)
    if (lead === 'off') continue
    const date = new Date((o.startAt ?? o.endAt)!)
    if (lead !== null && dayDiff(date, today) > lead) continue
    const next = upcomingStep(o, hidePast)
    if (!isDue(o) && !next?.isMissed && dayKey(date) === viewedKey) continue
    const step = next?.dueDate === viewedKey ? null : next
    const at = step ? Math.min(date.getTime(), parseDayKey(step.dueDate!).getTime()) : date.getTime()
    out.push({ occurrence: o, step, at })
  }
  return out.sort((a, b) => a.at - b.at).map(({ occurrence, step }) => ({ occurrence, step }))
}
