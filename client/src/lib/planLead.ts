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

/** A row in the Plan's Upcoming: an occurrence, or a stage standing in ahead of its occurrence. */
export type UpcomingEntry =
  | { kind: 'occurrence'; occurrence: Occurrence; date: Date }
  | { kind: 'stage'; occurrence: Occurrence; subtask: OccurrenceSubtask; date: Date }

const dayDiff = (date: Date, today: Date) => Math.round((sod(date).getTime() - today.getTime()) / 86_400_000)

/**
 * The Upcoming rows for pending dated occurrences from today on. An occurrence shows once it is within
 * its lead time; its next unticked stage from today on shows as its own row once within the stage's
 * (else the occurrence's). Non-deadlines and stages on the viewed day are left to the agenda and the
 * Stages section. `today` and `viewed` are local midnights.
 */
export function upcomingEntries(occurrences: Occurrence[], settingDays: number | null, today: Date, viewed: Date): UpcomingEntry[] {
  const todayKey = dayKey(today)
  const viewedKey = dayKey(viewed)
  const out: UpcomingEntry[] = []
  for (const o of occurrences) {
    const lead = effectivePlanLeadDays(o, settingDays)
    if (lead === 'off') continue
    const date = new Date((o.startAt ?? o.endAt)!)
    const onViewedDay = dayKey(date) === viewedKey
    const inherited = o.planLeadDays === null && o.activity.planLeadDays === null
    const rowLead = lead !== null && inherited && hasSessionGap(o) ? Math.max(lead, SESSION_GAP_DAYS) : lead
    if ((rowLead === null || dayDiff(date, today) <= rowLead) && (isDue(o) || !onViewedDay))
      out.push({ kind: 'occurrence', occurrence: o, date })

    let stage: OccurrenceSubtask | null = null
    for (const s of o.subtasks)
      if (!s.isDone && s.dueDate && s.dueDate >= todayKey && (!stage || s.dueDate < stage.dueDate!)) stage = s
    if (!stage || stage.dueDate === viewedKey) continue
    const stageDate = parseDayKey(stage.dueDate!)
    const stageLead = stage.planLeadDays ?? lead
    if (stageLead === null || dayDiff(stageDate, today) <= stageLead)
      out.push({ kind: 'stage', occurrence: o, subtask: stage, date: stageDate })
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime())
}
