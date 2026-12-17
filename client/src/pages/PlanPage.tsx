import { useState, useMemo, useEffect, useCallback } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, Plus, CalendarCheck, ArrowRight, Maximize2 } from 'lucide-react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { occurrencesApi, goalsApi, settingsApi, categoriesApi, tagsApi } from '@/lib/api'
import { recencyLabel } from '@/lib/goals'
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
import { effectivePlanLeadDays, upcomingEntries } from '@/lib/planLead'
import { isDue } from '@/lib/calendarLayout'
import { dayKey, shortDate, weekdayDate } from '@/lib/dates'
import { DatePicker } from '@/components/ui/DateTimePicker'
import { hasMissedStage, stagesOn } from '@/lib/stages'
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

// A stage row in Upcoming: "Due 15/1 · in 38 days", to the stage's own day.
function stageText(date: Date, today: Date): string {
  const days = Math.round((date.getTime() - today.getTime()) / 86_400_000)
  return `Due ${shortDate(date)} · ${awayText(days)}`
}

function upcomingText(o: Occurrence, today: Date): string {
  const ref = (o.startAt ?? o.endAt)!
  const days = upcomingDays(o, today)
  const date = o.isAllDay ? shortDate(ref) : `${shortDate(ref)}, ${formatTime(ref)}`
  const when = isDue(o) ? `Due ${date}` : date
  return `${when} · ${awayText(days)}`
}

// Shift an ISO datetime onto a target calendar date, preserving clock time.
function shiftToDate(iso: string, target: Date): string {
  const d = new Date(iso)
  d.setFullYear(target.getFullYear(), target.getMonth(), target.getDate())
  return d.toISOString()
}

function GoalHealthChip({ goal, onOpen }: { goal: Goal; onOpen: (g: Goal) => void }) {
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
        <p className="text-[10px] text-muted-foreground/70">{recencyLabel(goal.daysSinceLastOccurrence)}</p>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2.5">
        {goal.occurrenceStats && (
          <div className="flex w-20 items-center gap-1.5">
            <OccurrenceBar stats={goal.occurrenceStats} />
          </div>
        )}
      </div>
    </button>
  )
}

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
}: {
  event: Occurrence
  now: Date
  isToday: boolean
  onEdit: (o: Occurrence) => void
  onSchedule?: (o: Occurrence) => void
  onEditActivity?: (a: Activity) => void
  showDate?: boolean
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
          <OccurrenceListRow occurrence={event} timeText={agendaTimeText(event, showDate)} onEdit={onEdit} onSchedule={onSchedule} onEditActivity={onEditActivity} />
        </ul>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export function PlanPage() {
  const qc = useQueryClient()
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

  const current = picked ?? effectiveToday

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
  const dayStages = useMemo(() => stagesOn(allOccurrences, dayKey(current)), [allOccurrences, dateStr])

  const anyLoading = isLoading || (isToday && isLoadingAll)

  const { data: allGoals = [] } = useQuery({ queryKey: ['goals'], queryFn: () => goalsApi.list(), enabled: editingActivity !== undefined })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: () => categoriesApi.list(), enabled: editingActivity !== undefined })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: () => tagsApi.list(), enabled: editingActivity !== undefined })
  const { data: focusGoals = [] } = useQuery({ queryKey: ['goals', { status: 'focus' }], queryFn: () => goalsApi.list({ status: 'focus' }) })

  // Combined across every goal-linked activity, regardless of goal status - "did I do
  // something toward a goal today", not any one goal's own card.
  const { data: goalHeatmap } = useQuery({ queryKey: ['goals', 'heatmap'], queryFn: goalsApi.heatmap })

  // Unfinished also holds occurrences with a missed stage, but only the ones past their own day move.
  const overdueEvents = useMemo(
    () => (isToday ? allOccurrences.filter((o) => o.isBehind || hasMissedStage(o)).sort((a, b) => refTime(a) - refTime(b)) : []),
    [allOccurrences, isToday],
  )
  const sweepable = useMemo(() => overdueEvents.filter((o) => o.isBehind), [overdueEvents])

  // A planned occurrence that already has a time is a commitment on this day like any other, so
  // it belongs on the timeline - its dashed row styling is what says the time is a window. The
  // Planned section holds only the ones with no hour to place them at: planned all-day, or a
  // planned window whose start was never set.
  const isPlannedHold = useCallback((o: Occurrence) => o.isPlanned && (o.isAllDay || o.startAt === null), [])

  const timedEvents = useMemo(
    () =>
      occurrences
        .filter((o) => o.startAt !== null && !isPlannedHold(o) && !(isToday && o.isBehind))
        .sort((a, b) => refTime(a) - refTime(b)),
    [occurrences, isToday, isPlannedHold],
  )

  const plannedEvents = useMemo(() => occurrences.filter(isPlannedHold), [occurrences, isPlannedHold])

  const { data: allFloating = [] } = useQuery({
    queryKey: ['events', 'floating', 'withArchived'],
    queryFn: () => occurrencesApi.list({ floating: true, status: 'pending', includeArchived: true }),
    staleTime: 30 * 1000,
  })
  const unplannedFloating = useMemo(() => allFloating.filter((o) => !o.isPlanned), [allFloating])
  const floatingEvents = useMemo(() => unplannedFloating.filter((o) => !o.isArchived), [unplannedFloating])
  const archivedFloating = useMemo(() => unplannedFloating.filter((o) => o.isArchived), [unplannedFloating])
  const [allFloatingOpen, setAllFloatingOpen] = useState(false)

  // Every pending dated occurrence from today on, whichever day is being viewed: days remaining
  // are measured against now, like the calendar's Soon row (same query, same cache entry). Ones
  // already behind today are Unfinished's job. Deadlines show whatever day they fall on, because
  // this list is the one place that has to hold every deadline up to its lead time; anything else
  // only shows when it has a lead time, and not on the viewed day, where the agenda already has it.
  // A deadline's next stage gets a row of its own (`upcomingEntries`).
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
        .filter((o) => (o.startAt ?? o.endAt) !== null && refTime(o) >= effectiveToday.getTime())
        .filter((o) => effectivePlanLeadDays(o, deadlineHorizon) !== 'off')
        .sort((a, b) => refTime(a) - refTime(b)),
    [upcomingPending, effectiveToday.getTime(), deadlineHorizon],
  )
  const upcoming = useMemo(
    () => upcomingEntries(allUpcoming, deadlineHorizon, effectiveToday, dayStart),
    [allUpcoming, effectiveToday.getTime(), deadlineHorizon, dateStr],
  )
  const [allUpcomingOpen, setAllUpcomingOpen] = useState(false)

  const [upcomingCollapsed, setUpcomingCollapsed] = useState(() => localStorage.getItem(UPCOMING_COLLAPSED_KEY) === '1')
  function toggleUpcoming() {
    setUpcomingCollapsed((c) => {
      if (c) localStorage.removeItem(UPCOMING_COLLAPSED_KEY)
      else localStorage.setItem(UPCOMING_COLLAPSED_KEY, '1')
      return !c
    })
  }

  // Split the day's timeline around "now".
  const nowMs = now.getTime()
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
            <button onClick={prev} className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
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
        <div className="flex-1 overflow-y-auto px-4 py-5 md:px-6">
          <div className="mx-auto max-w-2xl">
            {anyLoading ? (
              <div className="flex items-center justify-center py-10">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              </div>
            ) : (
              <div className="flex flex-col gap-6">
                {/* Wrap-up / sweep */}
                {overdueEvents.length > 0 && (
                  <section className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-foreground">
                          {overdueEvents.length} unfinished item{overdueEvents.length === 1 ? '' : 's'}
                        </p>
                      </div>
                      {sweepable.length > 0 && (
                        <button
                          onClick={() => sweepMutation.mutate()}
                          disabled={sweepMutation.isPending}
                          className="flex shrink-0 items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          Move to tomorrow
                          <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
                        </button>
                      )}
                    </div>
                    <div className="mt-3 rounded-lg border border-border bg-card">
                      <ul>
                        {overdueEvents.map((event) => (
                          <OccurrenceListRow key={event.id} occurrence={event} timeText={agendaTimeText(event, true)} onEdit={openEdit} onEditActivity={setEditingActivity} />
                        ))}
                      </ul>
                    </div>
                  </section>
                )}

                {/* Timeline agenda */}
                <section>
                  <h2 className="mb-3 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {isToday ? 'Today' : 'Agenda'}
                  </h2>
                  {timedEvents.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border py-10 text-center">
                      <p className="text-sm text-muted-foreground">No events for this day.</p>
                      <button onClick={openCreate} className="text-sm text-primary hover:underline">Add an event</button>
                    </div>
                  ) : (
                    <>
                    {allDayEvents.length > 0 && (
                      <div className={`rounded-lg border border-border ${clockEvents.length > 0 ? 'mb-4' : ''}`}>
                        <ul>
                          {allDayEvents.map((e) => (
                            <OccurrenceListRow key={e.id} occurrence={e} timeText={agendaTimeText(e)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                          ))}
                        </ul>
                      </div>
                    )}
                    {clockEvents.length > 0 && (
                    <div className="grid items-stretch gap-x-3" style={{ gridTemplateColumns: 'max-content 0.75rem minmax(0, 1fr)' }}>
                      {pastEvents.map((e) => (
                        <TimelineRow key={e.id} event={e} now={now} isToday={isToday} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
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
                        <TimelineRow key={e.id} event={e} now={now} isToday={isToday} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                      ))}
                    </div>
                    )}
                    </>
                  )}
                </section>

                {dayStages.length > 0 && (
                  <section>
                    <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Stages</h2>
                    <div className="rounded-lg border border-border">
                      <StageList stages={dayStages} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                    </div>
                  </section>
                )}

                {/* Upcoming */}
                {upcoming.length > 0 && (
                  <section>
                    <div className="mb-2 flex items-center gap-1.5 px-1">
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
                    {!upcomingCollapsed && (
                      <div className="rounded-lg border border-border">
                        <ul>
                          {upcoming.map((entry) =>
                            entry.kind === 'stage' ? (
                              <StageListRow key={entry.subtask.id} stage={entry} timeText={stageText(entry.date, effectiveToday)} onEdit={openEdit} onEditActivity={setEditingActivity} />
                            ) : (
                              <OccurrenceListRow key={entry.occurrence.id} occurrence={entry.occurrence} timeText={upcomingText(entry.occurrence, effectiveToday)} onEdit={openEdit} onEditActivity={setEditingActivity} />
                            ),
                          )}
                        </ul>
                      </div>
                    )}
                  </section>
                )}

                {/* Planned */}
                {plannedEvents.length > 0 && (
                  <section>
                    <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Planned</h2>
                    <div className="rounded-lg border border-border">
                      <ul>
                        {plannedEvents.map((event) => (
                          <OccurrenceListRow key={event.id} occurrence={event} timeText={agendaTimeText(event)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                        ))}
                      </ul>
                    </div>
                  </section>
                )}

                {/* Floating */}
                {unplannedFloating.length > 0 && (
                  <section>
                    <div className="mb-2 flex items-center gap-1.5 px-1">
                      <h2 className="flex flex-1 items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Floating
                        <span className="font-mono font-normal text-muted-foreground/70">{floatingEvents.length}</span>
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
                    {floatingEvents.length > 0 && (
                      <div className="rounded-lg border border-border">
                        <ul>
                          {floatingEvents.map((event) => (
                            <OccurrenceListRow key={event.id} occurrence={event} timeText={agendaTimeText(event)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                )}

                {/* Goals close the page rather than open it: the day's own lists are what you came
                    for, and these two read as standing context you scroll down to, not a score to
                    clear before getting to work. */}
                {(focusGoals.length > 0 || (goalHeatmap && goalHeatmap.days.length > 0)) && (
                  <div className="mt-2 flex flex-col gap-6 border-t border-border pt-6">
                    {focusGoals.length > 0 && (
                      <section className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {focusGoals.map((g) => <GoalHealthChip key={g.id} goal={g} onOpen={setHistoryFor} />)}
                      </section>
                    )}

                    {/* Same shape as a goal card's heatmap, but summed across every goal-linked activity -
                        a habit strip for "worked toward something", not any one goal's own progress. Goals
                        with no linked occurrence anywhere show no grid rather than an empty one. */}
                    {goalHeatmap && goalHeatmap.days.length > 0 && (
                      <section className="rounded-lg border border-border p-4">
                        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Goal activity</h2>
                        <div className="sm:hidden">
                          <OccurrenceHeatmap heatmap={goalHeatmap} color="var(--color-primary)" weeks={15} showWeekdays />
                        </div>
                        <div className="hidden sm:block">
                          <OccurrenceHeatmap heatmap={goalHeatmap} color="var(--color-primary)" weeks={37} showWeekdays />
                        </div>
                      </section>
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
                <OccurrenceListRow key={event.id} occurrence={event} timeText={upcomingText(event, effectiveToday)} onEdit={openEdit} onEditActivity={setEditingActivity} />
              ))}
            </ul>
          </div>
        )}
      </Modal>

      <Modal open={allFloatingOpen} onClose={() => setAllFloatingOpen(false)} title={`Floating (${unplannedFloating.length})`}>
        <div className="flex flex-col gap-4">
          {floatingEvents.length > 0 && (
            <div className="rounded-lg border border-border">
              <ul>
                {floatingEvents.map((event) => (
                  <OccurrenceListRow key={event.id} occurrence={event} timeText={agendaTimeText(event)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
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
                    <OccurrenceListRow key={event.id} occurrence={event} timeText={agendaTimeText(event)} onEdit={openEdit} onSchedule={openSchedule} onEditActivity={setEditingActivity} />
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
