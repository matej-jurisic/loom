import { monthName, shortDate, weekdayDate, weekdayName } from './dates'

export type ViewMode = 'day' | '3day' | 'week' | 'month'

export const VIEW_OPTIONS: { value: ViewMode; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: '3day', label: '3 days' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
]

export function sod(d: Date): Date {
  const r = new Date(d)
  r.setHours(0, 0, 0, 0)
  return r
}

/** Start of the next local day. Not `+ 86400000`: a DST switch day is 23 or 25 hours long. */
export function eodMs(dayStartMs: number): number {
  return addDays(new Date(dayStartMs), 1).getTime()
}

/**
 * Wall-clock minutes from a day's local midnight to an instant - the grid's own axis, which always
 * runs 00:00 to 24:00. Elapsed minutes differ by the hour a DST switch adds or skips.
 */
export function wallMinute(ms: number, dayStartMs: number): number {
  const shift = new Date(ms).getTimezoneOffset() - new Date(dayStartMs).getTimezoneOffset()
  return (ms - dayStartMs) / 60000 - shift
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

export function startOfWeek(d: Date): Date {
  const r = new Date(d)
  const dow = r.getDay()
  r.setDate(r.getDate() - (dow === 0 ? 6 : dow - 1))
  r.setHours(0, 0, 0, 0)
  return r
}

/** The month view's cells: whole Monday-first weeks covering the month `d` falls in. */
export function monthGridDays(d: Date): Date[] {
  const first = new Date(d.getFullYear(), d.getMonth(), 1)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0)
  const start = startOfWeek(first)
  const end = addDays(startOfWeek(last), 7)
  const out: Date[] = []
  for (let c = start; c < end; c = addDays(c, 1)) out.push(c)
  return out
}

/** The first of the month `n` months from the one `d` falls in. */
export function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1)
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export function effectiveAllDayEnd(e: { startAt: string | null; endAt: string | null }): number {
  return e.endAt ? new Date(e.endAt).getTime() : new Date(e.startAt!).getTime() + 86400000
}

export function getEventDayRange(e: { startAt: string | null; endAt: string | null }, days: Date[]): { startIdx: number; endIdx: number } {
  const startMs = new Date(e.startAt!).getTime()
  const endMs = effectiveAllDayEnd(e)
  const viewStart = days[0].getTime()
  const dayMs = 86400000
  const startIdx = Math.max(0, Math.round((startMs - viewStart) / dayMs))
  const endIdx = Math.min(days.length, Math.round((endMs - viewStart) / dayMs))
  return { startIdx, endIdx }
}

export function assignAllDayRows(events: { id: string; startAt: string | null; endAt: string | null }[], days: Date[]): Array<{ id: string; row: number; startIdx: number; endIdx: number }> {
  const rowEnds: number[] = []
  return events.map((e) => {
    const { startIdx, endIdx } = getEventDayRange(e, days)
    let row = rowEnds.findIndex((end) => end <= startIdx)
    if (row === -1) {
      row = rowEnds.length
      rowEnds.push(endIdx)
    } else {
      rowEnds[row] = endIdx
    }
    return { id: e.id, row, startIdx, endIdx }
  })
}

export function formatDatetimeLocal(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`
}

export function formatDateInput(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`
}

// ── Label helpers ──────────────────────────────────────────────────────────

export function hourLabel(h: number): string {
  return `${String(h).padStart(2, '0')}:00`
}

export function timeLabel(iso: string): string {
  const d = new Date(iso)
  const h = d.getHours()
  const m = d.getMinutes()
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function pageTitle(view: ViewMode, days: Date[]): string {
  if (view === 'month') return `${monthName(days[0])} ${days[0].getFullYear()}`
  if (view === 'day') return weekdayDate(days[0], true, true)
  const f = days[0]
  const l = days[days.length - 1]
  return `${shortDate(f, f.getFullYear() !== l.getFullYear())} - ${shortDate(l, true)}`
}

export function compactTitle(view: ViewMode, days: Date[]): string {
  if (view === 'month') {
    const d = days[0]
    return d.getFullYear() === new Date().getFullYear() ? monthName(d) : `${monthName(d, false)} ${d.getFullYear()}`
  }
  if (view === 'day') return weekdayDate(days[0])
  return `${shortDate(days[0], false)} - ${shortDate(days[days.length - 1], false)}`
}

export function dayHeader(d: Date): string {
  return `${weekdayName(d)} ${d.getDate()}`
}

/**
 * Would the server have returned this occurrence for [startMs, endMs)? The calendar fetches a
 * day-range wider than it shows, so the neighbours are ready to swipe in, and narrows it back
 * with this. Mirrors the dated branches of the occurrence list's window filter.
 */
export function inDateRange(o: { startAt: string | null; endAt: string | null }, startMs: number, endMs: number): boolean {
  if (!o.startAt) return false
  const s = new Date(o.startAt).getTime()
  if (o.endAt) return s < endMs && new Date(o.endAt).getTime() > startMs
  return s >= startMs && s < endMs
}
