import { useState, useMemo, useEffect, useCallback } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, Plus, CalendarCheck, ArrowRight, Maximize2 } from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { occurrencesApi, goalsApi, settingsApi, categoriesApi, tagsApi } from '@/lib/api'
import { recencyLabel } from '@/lib/goals'
import { hasPassed, isAhead, isLapsed, useHidePast } from '@/lib/hidePast'
import { WIDE_QUERY, useMediaQuery } from '@/lib/useMediaQuery'
import { toastError } from '@/store/toasts'
import type { Activity, Occurrence, Goal } from '@/lib/types'
import { OccurrenceBar } from '@/components/goals/OccurrenceBar'
import { GoalTile } from '@/components/goals/GoalIcon'
import { GoalHistoryModal } from '@/components/goals/GoalHistoryModal'
import { OccurrenceHeatmap } from '@/components/events/OccurrenceHeatmap'
import { Modal } from '@/components/ui/Modal'
import { EventModal } from '@/components/events/EventModal'
import { ActivityModal } from '@/components/activities/ActivityModal'
import { OccurrenceListRow } from '@/components/events/OccurrenceListRow'
import { invalidateOccurrences } from '@/lib/invalidate'
import { planRowLead, upcomingEntries, upcomingSteps } from '@/lib/planLead'
import { isDue } from '@/lib/calendarLayout'
import { dayKey, parseDayKey, shortDate, weekdayDate } from '@/lib/dates'
import { DatePicker } from '@/components/ui/DateTimePicker'
import { stagesOn, unfinishedEntries, type UnfinishedEntry } from '@/lib/stages'
import { StageList, StageListRow } from '@/components/events/StageList'

// ── helpers ────────────────────────────────────────────────────────────────

function sod(d: Date): Date {
  const r = new Date(d)
  r.setHours(0, 0, 0, 0)
  return r
}

function addDays(d: Date, n: number): Date {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

// Sort key for a dated occurrence. Falls back to endAt so deadline-only occurrences
// (end, no start) sort by their deadline instead of collapsing to NaN.
function refTime(o: Occurrence): number {
  const ref = o.startAt ?? o.endAt
  return ref === null ? 0 : new Date(ref).getTime()
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

function formatDateInput(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`
}


function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
}


function formatTimeRange(event: Occurrence): string {
  if (event.isAllDay) return ''
  if (!event.startAt && event.endAt) return `Due ${formatTime(event.endAt)}`
  if (!event.startAt) return ''
  if (event.endAt) return `${formatTime(event.startAt)} - ${formatTime(event.endAt)}`
  return formatTime(event.startAt)
}

function agendaTimeText(event: Occurrence, showDate = false): string | null {
  const base = formatTimeRange(event)
  const dateRef = showDate ? event.startAt ?? event.endAt : null
  if (dateRef) return base ? `${shortDate(dateRef)}, ${base}` : shortDate(dateRef)
  return base || null
}


// Kept from when the section was Deadlines, so a saved collapse survives the rename.
const UPCOMING_COLLAPSED_KEY = 'loom-plan-deadlines-collapsed'

// "Due 12.10, 14:00 · in 6 days". Counted in calendar days from the effective today, so
// something tomorrow morning reads "tomorrow" late tonight rather than "in 0 days".
function upcomingDays(o: Occurrence, today: Date): number {
  return Math.round((sod(new Date((o.startAt ?? o.endAt)!)).getTime() - today.getTime()) / 86_400_000)
}

function awayText(days: number): string {
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`
}

// An Upcoming row's step: "15/1 · 38d", or "31/12 · 2d ago" once missed.
function stepText(day: string, today: Date): string {
  const date = parseDayKey(day)
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000)
  return `${shortDate(date, false)} · ${days > 1 ? `${days}d` : days < 0 ? `${-days}d ago` : awayText(days)}`
}

function upcomingText(o: Occurrence, today: Date): string {
  const ref = (o.startAt ?? o.endAt)!
  const days = upcomingDays(o, today)
  const time = formatTime(ref)
  const dayOnly = o.isAllDay || (isDue(o) && time === '23:59')
  const date = dayOnly ? shortDate(ref, false) : `${shortDate(ref, false)}, ${time}`
  const when = isDue(o) ? `Due ${date}` : date
  return `${when} · ${awayText(days)}`
}

// Shift an ISO datetime onto a target calendar date, preserving clock time.
function shiftToDate(iso: string, target: Date): string {
  const d = new Date(iso)
  d.setFullYear(target.getFullYear(), target.getMonth(), target.getDate())
  return d.toISOString()
}

function GoalHealthChip({ goal, hidePast, onOpen }: { goal: Goal; hidePast: boolean; onOpen: (g: Goal) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(goal)}
      className="flex min-w-0 items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-left transition-colors hover:bg-muted"
    >
      {goal.icon || goal.color
        ? <GoalTile icon={goal.icon} color={goal.color} size="sm" />
        : <span className="h-2 w-2 shrink-0 rounded-full bg-goal-focus" />}
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-foreground">{goal.title}</p>
        {!hidePast && <p className="text-[10px] text-muted-foreground/70">{recencyLabel(goal.daysSinceLastOccurrence)}</p>}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2.5">
        {!hidePast && goal.occurrenceStats && (
          <div className="flex w-20 items-center gap-1.5">
            <OccurrenceBar stats={goal.occurrenceStats} />
          </div>
        )}
      </div>
    </button>
  )
}

const SECTION_SCROLL = 'xl:-mb-5 xl:-mr-5 xl:overflow-y-auto xl:pb-5 xl:pr-3.5 xl:[scrollbar-gutter:stable]'

// ── Timeline row ──────────────────────────────────────────────────────────────

function relativeLabel(event: Occurrence, now: Date): { text: string; tone: 'now' | 'soon' | 'past' | 'none' } {
  if (event.status !== 'pending' || !event.startAt) return { text: '', tone: 'none' }
  const start = new Date(event.startAt).getTime()
  const end = event.endAt ? new Date(event.endAt).getTime() : start
  const t = now.getTime()
  if (t >= start && t <= end) return { text: 'now', tone: 'now' }
  const diffMin = Math.round((start - t) / 60000)
  if (diffMin > 0) {
    const h = Math.floor(diffMin / 60)
    const m = diffMin % 60
    // Keep it short so it never widens the time column.
    const text = h > 0 ? `in ${h}h` : `in ${m}m`
    return { text, tone: diffMin <= 60 ? 'soon' : 'none' }
  }
  return { text: '', tone: 'past' }
}

function TimelineRow({
  event,
  now,
  isToday,
  onEdit,
  onSchedule,
  onEditActivity,
  showDate,
  hidePast,
}: {
  event: Occurrence
  now: Date
  isToday: boolean
  onEdit: (o: Occurrence) => void
  onSchedule?: (o: Occurrence) => void
  onEditActivity?: (a: Activity) => void
  showDate?: boolean
  hidePast?: boolean
}) {
  const rel = isToday ? relativeLabel(event, now) : { text: '', tone: 'none' as const }
  const clock = event.startAt && !event.isAllDay ? formatTime(event.startAt) : '-'
  // Planned occurrences share the timeline with scheduled ones now, so the row itself has to
  // say which it is: "~" on the time and a hollow spine dot, the list-view echo of the
  // calendar's dashed block. Its time is a window it sits inside, not an appointment.
  const gutter = event.isPlanned && event.startAt ? `~${clock}` : clock
  // `contents` so these three divs become cells of the parent timeline grid,
  // sharing one content-sized time column across every row.
  return (
    <div className="contents">
      {/* Time gutter */}
      <div className="whitespace-nowrap pt-3 text-left">
        <p className="text-xs font-medium tabular-nums text-foreground">{gutter}</p>
        {rel.text && (
          <p
            className={`text-[10px] font-medium ${
              rel.tone === 'now' ? 'text-primary' : rel.tone === 'soon' ? 'text-foreground/70' : 'text-muted-foreground/60'
            }`}
          >
            {rel.text}
          </p>
        )}
      </div>
      {/* Spine */}
      <div className="relative flex justify-center">
        <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border" />
        <span
          className={`relative mt-4 h-2 w-2 rounded-full ring-4 ring-background ${
            event.isPlanned && event.status === 'pending'
              ? 'border-2 bg-background'
              : event.isOverdue
                ? 'bg-destructive'
                : rel.tone === 'now'
                ? 'bg-primary'
                : event.status === 'done'
                  ? 'bg-primary/40'
                  : 'bg-border'
          }`}
        />
      </div>
      {/* Card */}
      <div className="min-w-0 pb-2">
        <ul className="overflow-hidden rounded-lg border border-border">
          <OccurrenceListRow hidePast={hidePast} occurrence={event} timeText={agendaTimeText(event, showDate)} onEdit={onEdit} onSchedule={onSchedule} onEditActivity={onEditActivity} />
        </ul>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function PlanPage() {
  const qc = useQueryClient()
  const hidePast = useHidePast()
  // null follows the effective today, which sits on the previous calendar date until the day
  // boundary passes; only an explicit pick pins a day.
  const [picked, setPicked] = useState<Date | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [editingOccurrence, setEditingOccurrence] = useState<Occurrence | undefined>()
  const [defaultActivity, setDefaultActivity] = useState<Occurrence['activity'] | undefined>()
  const [defaultStartAt, setDefaultStartAt] = useState<string | undefined>()
  const [defaultEndAt, setDefaultEndAt] = useState<string | undefined>()
  const [focusStartAt, setFocusStartAt] = useState(false)
  const [scheduleMode, setScheduleMode] = useState(false)
  const [historyFor, setHistoryFor] = useState<Goal | null>(null)
  const [editingActivity, setEditingActivity] = useState<Activity | undefined>()

  // Live clock so the "now" line and relative labels stay honest.
  const [now, setNow] = useState<Date>(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])


  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get, staleTime: 5 * 60 * 1000 })

  const boundary = settings?.dayBoundaryTime ?? '00:00'
  const effectiveTodayMs = useMemo(() => {
    const [h, m] = boundary.split(':').map(Number)
    const b = new Date(now)
    b.setHours(h, m, 0, 0)
    return (now < b ? addDays(sod(now), -1) : sod(now)).getTime()
  }, [boundary, now])
  const effectiveToday = useMemo(() => new Date(effectiveTodayMs), [effectiveTodayMs])

  // With the past hidden there is no day before today to look at.
  const current = picked && !(hidePast && picked < effectiveToday) ? picked : effectiveToday
  const nowMs = now.getTime()
  const ahead = useCallback(
    (o: Occurrence) => !hidePast || isAhead(o, nowMs, effectiveTodayMs),
    [hidePast, nowMs, effectiveTodayMs],
  )

  const dayStart = sod(current)
  const dayEnd = addDays(dayStart, 1)
  const dateStr = formatDateInput(current)
  const isToday = isSameDay(current, effectiveToday)

  const { data: occurrences = [], isLoading } = useQuery({
    queryKey: ['events', 'plan', dayStart.toISOString(), dayEnd.toISOString()],
    queryFn: () => occurrencesApi.list({ startFrom: dayStart.toISOString(), endBefore: dayEnd.toISOString() }),
  })

  const { data: allOccurrences = [], isLoading: isLoadingAll } = useQuery({
    queryKey: ['events', 'all'],
    queryFn: () => occurrencesApi.list(),
  })
  const dayStages = useMemo(
    () => stagesOn(allOccurrences, dayKey(current)).filter((s) => !hidePast || !s.subtask.isDone),
    [allOccurrences, dateStr, hidePast],
  )

  const anyLoading = isLoading || (isToday && isLoadingAll)

  const { data: allGoals = [] } = useQuery({ queryKey: ['goals'], queryFn: () => goalsApi.list(), enabled: editingActivity !== undefined })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: () => categoriesApi.list(), enabled: editingActivity !== undefined })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: () => tagsApi.list(), enabled: editingActivity !== undefined })
  const { data: focusGoals = [] } = useQuery({ queryKey: ['goals', { status: 'focus' }], queryFn: () => goalsApi.list({ status: 'focus' }) })

  // Combined across every goal-linked activity, regardless of goal status - "did I do
  // something toward a goal today", not any one goal's own card.
  const { data: goalHeatmap } = useQuery({ queryKey: ['goals', 'heatmap'], queryFn: goalsApi.heatmap })

  // Unfinished also holds the missed stages Upcoming cannot, but only occurrences past their own day move.
  const unfinished = useMemo(() => (isToday && !hidePast ? unfinishedEntries(allOccurrences, effectiveToday) : []), [allOccurrences, isToday, hidePast, effectiveTodayMs])
  const sweepable = useMemo(() => unfinished.filter((e) => e.kind === 'occurrence').map((e) => e.occurrence), [unfinished])

  // A planned occurrence that already has a time is a commitment on this day like any other, so
  // it belongs on the timeline - its dashed row styling is what says the time is a window. The
  // Planned section holds only the ones with no hour to place them at: planned all-day, or a
  // planned window whose start was never set.
  const isPlannedHold = useCallback((o: Occurrence) => o.isPlanned && (o.isAllDay || o.startAt === null), [])

  const timedEvents = useMemo(
    () =>
      occurrences
        .filter((o) => o.startAt !== null && !isPlannedHold(o) && (hidePast ? ahead(o) : !(isToday && o.isBehind)))
        .sort((a, b) => refTime(a) - refTime(b)),
    [occurrences, isToday, isPlannedHold, hidePast, ahead],
  )

  const plannedEvents = useMemo(() => occurrences.filter((o) => isPlannedHold(o) && ahead(o)), [occurrences, isPlannedHold, ahead])

  const { data: allFloating = [] } = useQuery({
    queryKey: ['events', 'floating', 'withArchived'],
    queryFn: () => occurrencesApi.list({ floating: true, status: 'pending', includeArchived: true }),
    staleTime: 30 * 1000,
  })
  const unplannedFloating = useMemo(() => allFloating.filter((o) => !o.isPlanned && ahead(o)), [allFloating, ahead])
  const floatingEvents = useMemo(() => unplannedFloating.filter((o) => !o.isArchived), [unplannedFloating])
  const archivedFloating = useMemo(() => unplannedFloating.filter((o) => o.isArchived), [unplannedFloating])
  // With the past hidden, what ran out of time unfinished (missed stages too) waits here, undated.
  const lapsed = useMemo<UnfinishedEntry[]>(() => {
    if (!hidePast) return []
    const out: UnfinishedEntry[] = []
    for (const occurrence of allOccurrences) {
      if (occurrence.status !== 'pending') continue
      if (hasPassed(occurrence, nowMs, effectiveTodayMs)) {
        if (isLapsed(occurrence, nowMs, effectiveTodayMs)) out.push({ kind: 'occurrence', occurrence, date: new Date(refTime(occurrence)) })
        continue
      }
      for (const subtask of occurrence.subtasks)
        if (subtask.isMissed) out.push({ kind: 'stage', occurrence, subtask, date: parseDayKey(subtask.dueDate!) })
    }
    return out.sort((a, b) => b.date.getTime() - a.date.getTime())
  }, [hidePast, allOccurrences, nowMs, effectiveTodayMs])
  const lapsedRows = lapsed.map((entry) =>
    entry.kind === 'stage' ? (
      <StageListRow key={entry.subtask.id} stage={entry} onEdit={openEdit} onEditActivity={setEditingActivity} />
    ) : (
      <OccurrenceListRow hidePast={hidePast} key={entry.occurrence.id} occurrence={entry.occurrence} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
    ),
  )
  const [allFloatingOpen, setAllFloatingOpen] = useState(false)

  // Every pending dated occurrence from today on, whichever day is being viewed: days remaining
  // are measured against now, like the calendar's Soon row (same query, same cache entry). Ones
  // already behind today are Unfinished's job. Deadlines show whatever day they fall on, because
  // this list is the one place that has to hold every deadline up to its lead time; anything else
  // only shows when it has a lead time, and not on the viewed day, where the agenda already has it.
  // A row lists its next stage inside it, and that stage coming due brings the row in (`upcomingEntries`).
  const upcomingCutoff = effectiveToday.toISOString()
  const { data: upcomingPending = [] } = useQuery({
    queryKey: ['events', 'upcoming', upcomingCutoff],
    queryFn: () => occurrencesApi.list({ startFrom: upcomingCutoff, status: 'pending' }),
    staleTime: 30 * 1000,
  })
  const deadlineHorizon = settings?.deadlineHorizonDays ?? null
  const allUpcoming = useMemo(
    () =>
      upcomingPending
        .filter((o) => (o.startAt ?? o.endAt) !== null && refTime(o) >= effectiveToday.getTime() && ahead(o))
        .filter((o) => planRowLead(o, deadlineHorizon, effectiveToday, hidePast) !== 'off')
        .sort((a, b) => refTime(a) - refTime(b)),
    [upcomingPending, effectiveToday.getTime(), deadlineHorizon, ahead, hidePast],
  )
  const upcoming = useMemo(
    () => upcomingEntries(allUpcoming, deadlineHorizon, effectiveToday, dayStart, hidePast),
    [allUpcoming, effectiveToday.getTime(), deadlineHorizon, dateStr, hidePast],
  )
  const [allUpcomingOpen, setAllUpcomingOpen] = useState(false)

  const isWide = useMediaQuery(WIDE_QUERY)
  const [upcomingCollapsed, setUpcomingCollapsed] = useState(() => localStorage.getItem(UPCOMING_COLLAPSED_KEY) === '1')
  function toggleUpcoming() {
    setUpcomingCollapsed((c) => {
      if (c) localStorage.removeItem(UPCOMING_COLLAPSED_KEY)
      else localStorage.setItem(UPCOMING_COLLAPSED_KEY, '1')
      return !c
    })
  }

  const hasDated = unfinished.length > 0 || upcoming.length > 0
  const showHeatmap = !hidePast && goalHeatmap !== undefined && goalHeatmap.days.length > 0
  const hasFloating = unplannedFloating.length > 0 || lapsed.length > 0
  const hasUndated = hasFloating || focusGoals.length > 0 || showHeatmap
  const planColumns = hasDated && hasUndated
    ? 'xl:grid-cols-[minmax(340px,1fr)_minmax(0,1.2fr)_minmax(300px,0.9fr)]'
    : hasDated
      ? 'xl:grid-cols-[minmax(340px,1fr)_minmax(0,1.5fr)]'
      : hasUndated
        ? 'xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]'
        : ''

  // Split the day's timeline around "now".
  const allDayEvents = timedEvents.filter((e) => e.isAllDay)
  const clockEvents = timedEvents.filter((e) => !e.isAllDay)
  const isPast = (e: Occurrence) => new Date(e.endAt ?? e.startAt!).getTime() < nowMs
  const pastEvents = isToday ? clockEvents.filter(isPast) : []
  const futureEvents = isToday ? clockEvents.filter((e) => !isPast(e)) : clockEvents

  // Sweep overdue → tomorrow (relative to the effective today).
  const sweepMutation = useMutation({
    mutationFn: async () => {
      const tomorrow = addDays(effectiveToday, 1)
      await Promise.all(
        sweepable.map((o) =>
          occurrencesApi.patch(o.id, {
            startAt: o.startAt ? shiftToDate(o.startAt, tomorrow) : null,
            endAt: o.endAt ? shiftToDate(o.endAt, tomorrow) : null,
          }),
        ),
      )
    },
    onSuccess: () => {
      invalidateOccurrences(qc)
    },
    onError: (err) => toastError(err, 'Could not move overdue items.'),
  })

  function prev() { setPicked(addDays(current, -1)) }
  function next() { setPicked(addDays(current, 1)) }
  function goToday() { setPicked(null) }

  function openEdit(occurrence: Occurrence) {
    setDefaultActivity(undefined)
    setEditingOccurrence(occurrence)
    setFocusStartAt(false)
    setScheduleMode(false)
    setModalOpen(true)
  }
  function openSchedule(occurrence: Occurrence) {
    setDefaultActivity(undefined)
    setEditingOccurrence(occurrence)
    setFocusStartAt(true)
    setScheduleMode(true)
    setModalOpen(true)
  }
  function openCreate() {
    setDefaultActivity(undefined)
    setEditingOccurrence(undefined)
    setFocusStartAt(false)
    setScheduleMode(false)
    setModalOpen(true)
  }
  function closeModal() {
    setModalOpen(false)
    setEditingOccurrence(undefined)
    setDefaultActivity(undefined)
    setDefaultStartAt(undefined)
    setDefaultEndAt(undefined)
    setScheduleMode(false)
  }

  return (
    <div className="flex flex-1 overflow-hidden">
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
        {/* Header */}
        <header className="flex h-[57px] shrink-0 items-center gap-2 border-b border-border px-4 md:gap-3 md:px-6">
          <div className="flex items-center gap-0.5">
            <button onClick={prev} disabled={hidePast && isToday} className="disabled:pointer-events-none disabled:opacity-30 flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
            </button>
            <button onClick={next} className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
              <ChevronRight className="h-4 w-4" strokeWidth={2} />
            </button>
          </div>
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
            <span className="sm:hidden">{weekdayDate(current)}</span>
            <span className="hidden sm:inline">{weekdayDate(current, true)}</span>
          </h1>
          <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
            {!isToday && (
              <button onClick={goToday} className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted transition-colors">
                <CalendarCheck className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            )}
            <div className="hidden sm:block">
              <DatePicker
                compact
                clearable={false}
                min={hidePast ? formatDateInput(effectiveToday) : undefined}
                value={dateStr}
                onChange={(v) => {
                  const d = new Date(v + 'T00:00:00')
                  if (!isNaN(d.getTime())) setPicked(sod(d))
                }}
                className="border-border"
              />
            </div>
            <button onClick={openCreate} className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted transition-colors">
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>
        </header>

        {/* Canvas */}
        <div className="flex-1 overflow-y-auto px-4 py-5 md:px-6 xl:overflow-hidden xl:p-0">
          <div className="mx-auto max-w-2xl xl:h-full xl:max-w-none">
            {anyLoading ? (
              <div className="flex items-center justify-center py-10">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              </div>
            ) : (
              // From xl the day sits between what is dated around it and what has no date. Below xl the
              // columns dissolve (`contents`) into one list, which `order-*` puts in its own sequence.
              <div className={`flex flex-col gap-6 xl:grid xl:h-full xl:grid-rows-[minmax(0,1fr)] xl:gap-0 xl:divide-x xl:divide-border ${planColumns}`}>
                {hasDated && (
                  <div className="contents xl:grid xl:min-h-0 xl:min-w-0 xl:auto-rows-[minmax(0,max-content)] xl:grid-cols-[minmax(0,1fr)] xl:content-start xl:divide-y xl:divide-border">
                    {/* Wrap-up / sweep */}
                    {unfinished.length > 0 && (
                      <section className="order-1 xl:flex xl:min-h-0 xl:flex-col xl:p-5">
                        <div className="mb-2 flex items-center gap-1.5 px-1">
                          <h2 className="flex flex-1 items-center gap-1.5 text-xs font-semibold uppercase leading-[22px] tracking-wide text-muted-foreground">
                            Unfinished
                            <span className="font-mono font-normal text-muted-foreground/70">{unfinished.length}</span>
                          </h2>
                          {sweepable.length > 0 && (
                            <button
                              onClick={() => sweepMutation.mutate()}
                              disabled={sweepMutation.isPending}
                              className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
                            >
                              Move to tomorrow
                              <ArrowRight className="h-3 w-3" strokeWidth={2} />
                            </button>
                          )}
                        </div>
                        <div className={SECTION_SCROLL}>
                          <div className="rounded-lg border border-border">
                            <ul>
                              {unfinished.map((entry) =>
                                entry.kind === 'stage' ? (
                                  <StageListRow key={entry.subtask.id} stage={entry} timeText={`Due ${shortDate(entry.date)}`} onEdit={openEdit} onEditActivity={setEditingActivity} />
                                ) : (
                                  <OccurrenceListRow hidePast={hidePast} key={entry.occurrence.id} occurrence={entry.occurrence} timeText={agendaTimeText(entry.occurrence, true)} onEdit={openEdit} onEditActivity={setEditingActivity} />
                                ),
                              )}
                            </ul>
                          </div>
                        </div>
                      </section>
                    )}

                    {/* Upcoming */}
                    {upcoming.length > 0 && (
                      <section className="order-4 xl:flex xl:min-h-0 xl:flex-col xl:p-5">
                        <div className="mb-2 flex items-center gap-1.5 px-1">
                          {/* From xl Upcoming has its own place in the column, so it can't be collapsed there. */}
                          {isWide ? (
                            <h2 className="flex flex-1 items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                              Upcoming
                              <span className="font-mono font-normal text-muted-foreground/70">{upcoming.length}</span>
                            </h2>
                          ) : (
                            <button
                              type="button"
                              onClick={toggleUpcoming}
                              aria-expanded={!upcomingCollapsed}
                              className="flex flex-1 items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground transition-colors hover:text-foreground"
                            >
                              Upcoming
                              <span className="font-mono font-normal text-muted-foreground/70">{upcoming.length}</span>
                              <ChevronDown className={`ml-auto h-3.5 w-3.5 transition-transform ${upcomingCollapsed ? '' : 'rotate-180'}`} strokeWidth={2} />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setAllUpcomingOpen(true)}
                            aria-label="View all upcoming"
                            title="View all upcoming"
                            className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                          >
                            <Maximize2 className="h-3.5 w-3.5" strokeWidth={2} />
                          </button>
                        </div>
                        {(isWide || !upcomingCollapsed) && (
                          <div className={SECTION_SCROLL}>
                            <div className="rounded-lg border border-border">
                              <ul>
                                {upcoming.map(({ occurrence, step }) => (
                                  <OccurrenceListRow compact steps={step ? [step] : undefined} stepText={(s) => stepText(s.dueDate!, effectiveToday)} hidePast={hidePast} key={occurrence.id} occurrence={occurrence} timeText={upcomingText(occurrence, effectiveToday)} daysLeft={upcomingDays(occurrence, effectiveToday)} leadDays={planRowLead(occurrence, deadlineHorizon, effectiveToday, hidePast) as number | null} onEdit={openEdit} onEditActivity={setEditingActivity} />
                                ))}
                              </ul>
                            </div>
                          </div>
                        )}
                      </section>
                    )}
                  </div>
                )}

                <div className="contents xl:grid xl:min-h-0 xl:min-w-0 xl:auto-rows-[minmax(0,max-content)] xl:grid-cols-[minmax(0,1fr)] xl:content-start xl:divide-y xl:divide-border">
                  {/* Timeline agenda */}
                  <section className="order-2 xl:flex xl:min-h-0 xl:flex-col xl:p-5">
                    <h2 className="mb-3 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground xl:mb-2 xl:leading-[22px]">
                      {isToday ? 'Today' : 'Agenda'}
                    </h2>
                    {timedEvents.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-10 text-center">
                        <p className="text-sm text-muted-foreground">{hidePast && isToday ? 'Nothing left today.' : 'No events for this day.'}</p>
                        <button onClick={openCreate} className="text-sm text-primary hover:underline">Add an event</button>
                      </div>
                    ) : (
                      <div className={SECTION_SCROLL}>
                      {allDayEvents.length > 0 && (
                        <div className={`rounded-lg border border-border ${clockEvents.length > 0 ? 'mb-4' : ''}`}>
                          <ul>
                            {allDayEvents.map((e) => (
                              <OccurrenceListRow hidePast={hidePast} key={e.id} occurrence={e} timeText={agendaTimeText(e)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                            ))}
                          </ul>
                        </div>
                      )}
                      {clockEvents.length > 0 && (
                      <div className="grid items-stretch gap-x-3" style={{ gridTemplateColumns: 'max-content 0.75rem minmax(0, 1fr)' }}>
                        {pastEvents.map((e) => (
                          <TimelineRow hidePast={hidePast} key={e.id} event={e} now={now} isToday={isToday} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                        ))}
                        {isToday && (
                          <div className="contents">
                            <div className="flex items-center whitespace-nowrap py-1">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-primary tabular-nums">
                                {formatTime(now.toISOString())}
                              </span>
                            </div>
                            <div className="flex items-center justify-center py-1">
                              <span className="h-2 w-2 rounded-full bg-primary ring-4 ring-background" />
                            </div>
                            <div className="flex items-center py-1">
                              <span className="h-px w-full bg-primary/40" />
                            </div>
                          </div>
                        )}
                        {futureEvents.map((e) => (
                          <TimelineRow hidePast={hidePast} key={e.id} event={e} now={now} isToday={isToday} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                        ))}
                      </div>
                      )}
                      </div>
                    )}
                  </section>

                  {dayStages.length > 0 && (
                    <section className="order-3 xl:flex xl:min-h-0 xl:flex-col xl:p-5">
                      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Stages</h2>
                      <div className={SECTION_SCROLL}>
                        <div className="rounded-lg border border-border">
                          <StageList stages={dayStages} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                        </div>
                      </div>
                    </section>
                  )}

                  {/* Planned */}
                  {plannedEvents.length > 0 && (
                    <section className="order-5 xl:flex xl:min-h-0 xl:flex-col xl:p-5">
                      <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Planned</h2>
                      <div className={SECTION_SCROLL}>
                        <div className="rounded-lg border border-border">
                          <ul>
                            {plannedEvents.map((event) => (
                              <OccurrenceListRow hidePast={hidePast} key={event.id} occurrence={event} timeText={agendaTimeText(event)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                            ))}
                          </ul>
                        </div>
                      </div>
                    </section>
                  )}
                </div>

                {hasUndated && (
                  <div className="contents xl:grid xl:min-h-0 xl:min-w-0 xl:auto-rows-[minmax(0,max-content)] xl:grid-cols-[minmax(0,1fr)] xl:content-start xl:divide-y xl:divide-border">
                    {/* Floating */}
                    {hasFloating && (
                      <section className="order-6 xl:flex xl:min-h-0 xl:flex-col xl:p-5">
                        <div className="mb-2 flex items-center gap-1.5 px-1">
                          <h2 className="flex flex-1 items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                            Floating
                            <span className="font-mono font-normal text-muted-foreground/70">{lapsed.length + floatingEvents.length}</span>
                          </h2>
                          <button
                            type="button"
                            onClick={() => setAllFloatingOpen(true)}
                            aria-label="View all floating"
                            title="View all floating"
                            className="rounded p-1 text-muted-foreground transition-colors hover:text-foreground"
                          >
                            <Maximize2 className="h-3.5 w-3.5" strokeWidth={2} />
                          </button>
                        </div>
                        {lapsed.length + floatingEvents.length > 0 && (
                          <div className={SECTION_SCROLL}>
                            <div className="rounded-lg border border-border">
                              <ul>
                                {lapsedRows}
                                {floatingEvents.map((event) => (
                                  <OccurrenceListRow hidePast={hidePast} key={event.id} occurrence={event} timeText={agendaTimeText(event)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                                ))}
                              </ul>
                            </div>
                          </div>
                        )}
                      </section>
                    )}

                    {/* Goals close the page rather than open it: the day's own lists are what you came
                        for, and these two read as standing context you scroll down to, not a score to
                        clear before getting to work. */}
                    {(focusGoals.length > 0 || showHeatmap) && (
                      <div className="order-7 mt-2 flex flex-col gap-6 border-t border-border pt-6 xl:mt-0 xl:overflow-y-auto xl:border-t-0 xl:py-5 xl:pl-5 xl:pr-3.5 xl:[scrollbar-gutter:stable]">
                        {focusGoals.length > 0 && (
                          <section className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
                            {focusGoals.map((g) => <GoalHealthChip key={g.id} goal={g} hidePast={hidePast} onOpen={setHistoryFor} />)}
                          </section>
                        )}

                        {/* Same shape as a goal card's heatmap, but summed across every goal-linked activity -
                            a habit strip for "worked toward something", not any one goal's own progress. Goals
                            with no linked occurrence anywhere show no grid rather than an empty one. */}
                        {showHeatmap && (
                          <section className="rounded-lg border border-border p-4">
                            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Goal activity</h2>
                            <div className="sm:hidden xl:block">
                              <OccurrenceHeatmap heatmap={goalHeatmap} color="var(--color-primary)" weeks={15} showWeekdays />
                            </div>
                            <div className="hidden sm:block xl:hidden">
                              <OccurrenceHeatmap heatmap={goalHeatmap} color="var(--color-primary)" weeks={37} showWeekdays />
                            </div>
                          </section>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <Modal open={allUpcomingOpen} onClose={() => setAllUpcomingOpen(false)} title={`Upcoming (${allUpcoming.length})`}>
        {allUpcoming.length === 0 ? null : (
          <div className="rounded-lg border border-border">
            <ul>
              {allUpcoming.map((event) => (
                <OccurrenceListRow compact steps={upcomingSteps(event, hidePast)} stepText={(s) => stepText(s.dueDate!, effectiveToday)} hidePast={hidePast} key={event.id} occurrence={event} timeText={upcomingText(event, effectiveToday)} daysLeft={upcomingDays(event, effectiveToday)} leadDays={planRowLead(event, deadlineHorizon, effectiveToday, hidePast) as number | null} onEdit={openEdit} onEditActivity={setEditingActivity} />
              ))}
            </ul>
          </div>
        )}
      </Modal>

      <Modal open={allFloatingOpen} onClose={() => setAllFloatingOpen(false)} title={`Floating (${lapsed.length + unplannedFloating.length})`}>
        <div className="flex flex-col gap-4">
          {lapsed.length + floatingEvents.length > 0 && (
            <div className="rounded-lg border border-border">
              <ul>
                {lapsedRows}
                {floatingEvents.map((event) => (
                  <OccurrenceListRow hidePast={hidePast} key={event.id} occurrence={event} timeText={agendaTimeText(event)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                ))}
              </ul>
            </div>
          )}
          {archivedFloating.length > 0 && (
            <section>
              <h3 className="mb-2 flex items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Archived
                <span className="font-mono font-normal text-muted-foreground/70">{archivedFloating.length}</span>
              </h3>
              <div className="rounded-lg border border-border">
                <ul>
                  {archivedFloating.map((event) => (
                    <OccurrenceListRow hidePast={hidePast} key={event.id} occurrence={event} timeText={agendaTimeText(event)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                  ))}
                </ul>
              </div>
            </section>
          )}
        </div>
      </Modal>

      <GoalHistoryModal
        open={historyFor !== null}
        goal={historyFor}
        color={historyFor?.color ?? undefined}
        onClose={() => setHistoryFor(null)}
      />

      <EventModal
        key={`${editingOccurrence?.id ?? defaultActivity?.id ?? 'new'}-${scheduleMode}-${defaultStartAt ?? ''}`}
        open={modalOpen}
        onClose={closeModal}
        occurrence={editingOccurrence}
        defaultActivity={defaultActivity}
        defaultStartAt={defaultStartAt}
        defaultEndAt={defaultEndAt}
        focusStartAt={focusStartAt}
        scheduleOnly={scheduleMode}
      />

      <ActivityModal
        key={editingActivity?.id ?? 'none'}
        open={editingActivity !== undefined}
        onClose={() => setEditingActivity(undefined)}
        activity={editingActivity}
        goals={allGoals}
        categories={categories}
        tags={tags}
      />
    </div>
  )
}
