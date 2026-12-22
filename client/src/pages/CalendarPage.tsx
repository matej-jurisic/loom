import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from 'react'
import { flushSync } from 'react-dom'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { activitiesApi, occurrencesApi, settingsApi, goalsApi, categoriesApi, tagsApi } from '@/lib/api'
import type { Activity, Occurrence } from '@/lib/types'
import { EventModal } from '@/components/events/EventModal'
import { EventDetailModal } from '@/components/events/EventDetailModal'
import { MoveOrSkipModal } from '@/components/events/MoveOrSkipModal'
import type { PendingMove } from '@/components/events/MoveOrSkipModal'
import { ActivityModal } from '@/components/activities/ActivityModal'
import { DAY_MIN, linearScale, compactScale, gutterLabels } from '@/lib/timeScale'
import type { TimeScale } from '@/lib/timeScale'
import { DayColumn } from '@/components/calendar/DayColumn'
import { useCalendarModals } from '@/lib/useCalendarModals'
import { useOccurrenceMutations } from '@/lib/useOccurrenceMutations'
import { CalendarHeader } from '@/components/calendar/CalendarHeader'
import { ActivityPalette } from '@/components/calendar/ActivityPalette'
import { paletteTagVariants } from '@/lib/paletteTags'
import { CalendarFilterModal } from '@/components/calendar/CalendarFilterModal'
import { CalendarTray } from '@/components/calendar/CalendarTray'
import { MonthDayModal, MonthGrid } from '@/components/calendar/MonthGrid'
import { SwipeTrack } from '@/components/calendar/SwipeTrack'
import { SWIPE_SLOP_PX, releaseVelocity, swipeSettleDays } from '@/lib/calendarSwipe'
import type { SwipeSample } from '@/lib/calendarSwipe'
import type { FloatingDragInfo } from '@/components/calendar/TrayPillRow'
import { VIEW_OPTIONS, addDays, addMonths, monthGridDays, assignAllDayRows, dayHeader, effectiveAllDayEnd, eodMs, formatDateInput, formatDatetimeLocal, inDateRange, isSameDay, sod, startOfWeek, timeLabel, wallMinute } from '@/lib/calendarDates'
import type { ViewMode } from '@/lib/calendarDates'
import { DUE_PIN_PX, MIN_EVENT_PX, dragStartFor, duePinTop, dueRowRef, eventAllDayColors, isDueOccurrence, isEODDue, activityColor, occurrenceColor, occursOnDay, snapToGrid, snapToGridDue, calendarTitle } from '@/lib/calendarLayout'
import { useCalendarColorBy } from '@/lib/useCalendarColorBy'
import { isAhead, isLapsed, useHidePast, useMinuteClock } from '@/lib/hidePast'
import { useCalendarFilter } from '@/lib/useCalendarFilter'
import { activeFilterCount, filterOccurrences } from '@/lib/occurrenceView'
import { stagesOn } from '@/lib/stages'
import type { Stage } from '@/lib/stages'
import { dayKey } from '@/lib/dates'
import { CalendarClock } from 'lucide-react'

const DEFAULT_HOUR_PX = 64
const MIN_HOUR_PX = 32
const MAX_HOUR_PX = 128
// Span given to an occurrence created by a single click or tap on empty grid.
const CLICK_CREATE_MINUTES = 30
// The palette lists activities with at least this many timed spans: a one-off is not worth a chip.
const PALETTE_MIN_SPANS = 2
const PILL_DROP_MINUTES = 60
// Longest touch that still counts as a tap. A press held past this was going for the long-press
// create and let go early, or was a finger parked on the grid mid-scroll - neither is a create.
// Comfortably under the 350ms the long press itself needs.
const TAP_MAX_MS = 250
// Momentum scrolling is stopped by landing a finger on it, and that lands as a pointerdown with no
// movement - a tap in every respect except intent. A touch this soon after the last scroll event is
// treated as arresting the scroll instead.
const SCROLL_SETTLE_MS = 400
// How long a scroll anchor stays live. One gesture can move the grid across
// several renders a few ms apart, and the anchor has to survive all of them;
// anything arriving later is a different change and gets no say.
const ANCHOR_TTL_MS = 120


/** One day's compact scale: its empty stretches elided around the blocks it will draw. */
function compactScaleFor(day: Date, calendarEvents: Occurrence[], hourPx: number): TimeScale {
  const ds = sod(day).getTime()
  const de = eodMs(ds)
  // Segments are exactly the spans handed over - nothing is padded - so a
  // block that draws taller than its own duration (layoutDay's 15-minute
  // floor, then MIN_EVENT_PX) would spill onto the block stacked under it.
  // Hand over what the block will really occupy instead of its raw span.
  const minSpanMin = Math.max(15, (MIN_EVENT_PX / hourPx) * 60)
  const ranges: Array<[number, number]> = []
  for (const e of calendarEvents) {
    if (!occursOnDay(e, ds, de)) continue
    const startMs = new Date(e.startAt!).getTime()
    const endMs = e.endAt ? new Date(e.endAt).getTime() : startMs
    const lineMin = Math.max(0, wallMinute(startMs, ds))
    // A due pin's pill sits above its line, so it reserves the stretch before its moment.
    const startMin = e.endAt ? lineMin : Math.max(0, lineMin - Math.max(15, (DUE_PIN_PX / hourPx) * 60))
    const endMin = e.endAt ? Math.max(wallMinute(endMs, ds), startMin + minSpanMin) : Math.max(lineMin, startMin + 15)
    ranges.push([startMin, Math.min(DAY_MIN, endMin)])
  }
  // No anchor for "now": compact mode doesn't draw the now line, so reserving a
  // segment for it would only put a stray segment break in the middle of the
  // stack with nothing to explain it.
  return compactScale(ranges, hourPx)
}

/** Minutes past midnight as HH:mm. */
function minuteLabel(min: number): string {
  const m = Math.round(min)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

function noop() {}

/** The month view's fetch: every occurrence over the whole weeks the grid draws. */
function monthQuery(cells: Date[]) {
  const start = cells[0].toISOString()
  const end = addDays(cells[cells.length - 1], 1).toISOString()
  return {
    queryKey: ['events', 'calendar-month', start, end],
    queryFn: () => occurrencesApi.list({ startFrom: start, endBefore: end }),
  }
}

// ── CalendarPage ─────────────────────────────────────────────────────────────

export function CalendarPage() {
  const colorBy = useCalendarColorBy()
  const hidePast = useHidePast()
  const nowMs = useMinuteClock(hidePast)
  const [filters, setFilters] = useCalendarFilter()
  const [filterOpen, setFilterOpen] = useState(false)
  const [view, setView] = useState<ViewMode>(() => {
    const saved = localStorage.getItem('loom-calendar-view')
    return saved === 'week' || saved === '3day' || saved === 'month' ? saved : 'day'
  })
  const [datePopOpen, setDatePopOpen] = useState(false)
  const datePopRef = useRef<HTMLDivElement>(null)
  // Read through `current` and written through `setCurrent`, which stop at today with the past hidden.
  const [rawCurrent, setRawCurrent] = useState(() => {
    const savedView = localStorage.getItem('loom-calendar-view')
    // Session-scoped on purpose: coming back mid-session restores the viewed
    // day, but a fresh launch always starts on today.
    const savedDate = sessionStorage.getItem('loom-calendar-date')
    let d = savedDate ? new Date(savedDate + 'T00:00:00') : new Date()
    if (isNaN(d.getTime())) d = new Date()
    return savedView === 'week' && !hidePast ? startOfWeek(d) : d
  })
  const modals = useCalendarModals()
  const [monthDay, setMonthDay] = useState<Date | null>(null)
  const { openCreate, openDetail, openEdit, openEditActivity, openDuplicate, openSchedule, openFollowUp } = modals
  const [pendingMove, setPendingMove] = useState<PendingMove | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const timeGridRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    startDayIdx: number
    startClientX: number
    startClientY: number
    startY: number
    /** Where the press landed in time. Survives the switch to the linear scale, which startY does not. */
    startMin: number
    isDrag: boolean
  } | null>(null)
  const pendingTouchRef = useRef<{
    pointerId: number
    startClientX: number
    startClientY: number
    startDayIdx: number
    startY: number
    startMin: number
    timer: ReturnType<typeof setTimeout>
    /** Pressed on an event's minimum-height overflow zone: the tap belongs to that event, not the grid. */
    startedOnBlock: boolean
    downAt: number
    /** Where the view sat when the finger landed; a change means the grid moved under it. */
    scrollTop: number
    /** Landed on a still-scrolling view, so this press is stopping it rather than pointing at a time. */
    arrestingScroll: boolean
  } | null>(null)
  /** Last scroll of the time grid, in `performance.now()` terms. See SCROLL_SETTLE_MS. */
  const lastScrollAtRef = useRef(0)
  /**
   * Pointer type of the press in progress. A touch is followed by compatibility mouse events, which
   * would otherwise re-enter the mouse handler and open the snapshot past every guard the touch path
   * just applied. Pointerdown always precedes them, so this is set by the time they arrive.
   */
  const lastPointerTypeRef = useRef<string>('mouse')
  const autoScrollRef = useRef<{ rafId: number; clientX: number; clientY: number } | null>(null)
  const [dragOverlays, setDragOverlays] = useState<Map<number, { topPx: number; heightPx: number }>>(
    () => new Map(),
  )
  const eventMoveRef = useRef<{
    event: Occurrence
    durationMs: number
    offsetPx: number
    isDragging: boolean
    /** The drop duplicates instead of moving: Ctrl on mouse, a second finger on touch. */
    copy: boolean
  } | null>(null)
  // The touch press on a block, while it can still turn into a copy drag. A second finger landing
  // on the same block (or anywhere, once the drag is armed) calls armCopy instead of starting a pinch.
  const touchPressRef = useRef<{ pointerId: number; armCopy: (x: number, y: number) => boolean } | null>(null)
  // True from a two-finger copy arming until every finger is up: no pinch, no grid tap, no scroll.
  const copyGestureRef = useRef(false)
  const suppressClickRef = useRef(false)
  const [hoverLine, setHoverLine] = useState<{ dayIdx: number; topPx: number; label: string } | null>(null)
  const [moveOverlay, setMoveOverlay] = useState<{ dayIdx: number; topPx: number; heightPx: number } | null>(null)
  const [movingEventId, setMovingEventId] = useState<string | null>(null)
  const [pendingAllDayDragId, setPendingAllDayDragId] = useState<string | null>(null)
  const [resizingEventId, setResizingEventId] = useState<string | null>(null)
  const [resizeOverlay, setResizeOverlay] = useState<Map<number, { topPx: number; heightPx: number }>>(() => new Map())
  const resizeDragActiveRef = useRef(false)
  const resizeStateRef = useRef<{
    origStartMs: number
    origEndMs: number
    side: 'top' | 'bottom'
  } | null>(null)
  const swipeRef = useRef<{ direction: 'horizontal' | 'vertical'; startX: number } | null>(null)
  const [navDir, setNavDir] = useState<'forward' | 'back' | null>(null)
  const [navCount, setNavCount] = useState(0)
  const navDirTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const allDayDragStateRef = useRef<{ curDayIdx: number; isDue: boolean } | null>(null)
  const allDayDragActiveRef = useRef(false)
  const floatRowRef = useRef<HTMLDivElement>(null)
  const allDayRowRef = useRef<HTMLDivElement>(null)
  const dragDropTargetRef = useRef<'float' | 'allday' | null>(null)
  const dragDropDayIdxRef = useRef<number | null>(null)
  const [dragDropTarget, setDragDropTarget] = useState<'float' | 'allday' | null>(null)
  const [dragDropDayIdx, setDragDropDayIdx] = useState<number | null>(null)
  const [isDraggingGridEvent, setIsDraggingGridEvent] = useState(false)
  const [isDraggingPill, setIsDraggingPill] = useState(false)
  // Only read as a dependency: the Due row's fold test measures where the grid
  // starts, which moves whenever the tray above it changes height.
  const [trayHeight, setTrayHeight] = useState(0)

  const [hourPx, setHourPx] = useState(() => {
    const saved = localStorage.getItem('loom-calendar-zoom')
    const n = saved ? parseInt(saved, 10) : DEFAULT_HOUR_PX
    return isNaN(n) ? DEFAULT_HOUR_PX : Math.min(MAX_HOUR_PX, Math.max(MIN_HOUR_PX, n))
  })
  const hourPxRef = useRef(hourPx)
  hourPxRef.current = hourPx
  const pinchActiveRef = useRef(false)

  // Compact mode elides the empty stretches of each day. Any drag suspends it for
  // the duration of the gesture, so dragging always happens on a true 0-24 grid.
  const [compact, setCompact] = useState(() => localStorage.getItem('loom-calendar-compact') === '1')
  // Activity palette: an armed activity turns a grid click or drawn span into a saved occurrence.
  const [paletteOpen, setPaletteOpen] = useState(() => localStorage.getItem('loom-calendar-palette') === '1')
  // The armed chip and which of its tag variants (paletteTagVariants) it is on.
  const [armed, setArmed] = useState<{ activityId: string; variant: number } | null>(null)
  const [dragExpanded, setDragExpanded] = useState(false)
  const compactActive = compact && !dragExpanded
  const compactRef = useRef(compact)
  compactRef.current = compact
  const dragExpandedRef = useRef(dragExpanded)
  dragExpandedRef.current = dragExpanded
  const scalesRef = useRef<TimeScale[]>([])
  const gridHeightRef = useRef(0)
  // A minute to hold still at a fixed screen position across a scale change, applied
  // once the new scale has rendered. Every scale change - toggling compact, a drag
  // expanding the grid, zooming - goes through this, so none of them jump the view.
  const anchorRef = useRef<{ dayIdx: number; min: number; viewportY: number; at: number } | null>(null)
  const dragSpacerRef = useRef<HTMLDivElement>(null)


  const { data: settings } = useQuery({
    queryKey: ['settings'],
    queryFn: settingsApi.get,
    staleTime: 5 * 60 * 1000,
  })

  // Only the activity editor needs these, and it opens from a menu deep in the detail modal, so
  // they stay off the calendar's own load path.
  const { data: goals = [] } = useQuery({
    queryKey: ['goals'],
    queryFn: () => goalsApi.list(),
    enabled: modals.activityModal.open,
  })

  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: () => categoriesApi.list(),
    enabled: modals.activityModal.open,
  })

  const { data: tags = [] } = useQuery({
    queryKey: ['tags'],
    queryFn: () => tagsApi.list(),
    enabled: modals.activityModal.open,
  })

  // Effective "today" respecting the day boundary
  const effectiveTodayMs = useMemo(() => {
    const boundary = settings?.dayBoundaryTime ?? '00:00'
    const now = hidePast ? new Date(nowMs) : new Date()
    const [h, m] = boundary.split(':').map(Number)
    const b = new Date(now)
    b.setHours(h, m, 0, 0)
    return (now < b ? addDays(sod(now), -1) : sod(now)).getTime()
  }, [settings?.dayBoundaryTime, hidePast, nowMs])
  const effectiveToday = useMemo(() => new Date(effectiveTodayMs), [effectiveTodayMs])

  const notBeforeToday = (d: Date) => (hidePast && d < effectiveToday ? effectiveToday : d)
  const current = notBeforeToday(rawCurrent)
  function setCurrent(next: Date | ((d: Date) => Date)) {
    setRawCurrent((d) => notBeforeToday(typeof next === 'function' ? next(notBeforeToday(d)) : next))
  }
  // With the past hidden a week runs from whatever day it is opened on, so it can start today.
  const weekStart = (d: Date) => (hidePast ? d : startOfWeek(d))
  const ahead = useCallback(
    (o: Occurrence) => !hidePast || isAhead(o, nowMs, effectiveTodayMs),
    [hidePast, nowMs, effectiveTodayMs],
  )

  // Days to render
  const days = useMemo<Date[]>(() => {
    if (view === 'day' || view === 'month') return [sod(current)]
    if (view === '3day') return Array.from({ length: 3 }, (_, i) => addDays(sod(current), i))
    return Array.from({ length: 7 }, (_, i) => addDays(sod(current), i))
  }, [view, current])

  const rangeStart = days[0]
  // How many days the view can still go back: none past today when the past is hidden.
  const daysBack = hidePast ? Math.max(0, Math.round((rangeStart.getTime() - effectiveTodayMs) / 86400000)) : Infinity
  const atStart = hidePast && (view === 'month'
    ? current.getFullYear() === effectiveToday.getFullYear() && current.getMonth() === effectiveToday.getMonth()
    : daysBack === 0)
  const rangeEnd = addDays(days[days.length - 1], 1)
  // The views either side of this one, drawn off-screen while a swipe is live.
  const prevDays = useMemo(() => days.map((d) => addDays(d, -days.length)), [days])
  const nextDays = useMemo(() => days.map((d) => addDays(d, days.length)), [days])
  // Fetched as one range spanning all three views, so whatever a swipe drags into
  // sight is already loaded, and is still in the placeholder data once it lands.
  const fetchStart = prevDays[0]
  const fetchEnd = addDays(nextDays[nextDays.length - 1], 1)
  const { rescheduleEvent, rescheduleFromAllDay, scheduleFloating, makeEventFloat, makeEventAllDay, createFromPalette } = useOccurrenceMutations({
    rangeStart: fetchStart,
    rangeEnd: fetchEnd,
    setPendingMove,
  })

  const { data: activities = [] } = useQuery({
    queryKey: ['activities'],
    queryFn: () => activitiesApi.list(),
    enabled: paletteOpen && view !== 'month',
  })
  // Activities drawn as a timed span at least twice (deadlines and one-offs stay out), most
  // occurrences in the last year first, as in the create dialog's picker.
  const paletteActivities = useMemo(
    () => activities
      .filter((a) => !a.isArchived && (a.timedSpanCount ?? 0) >= PALETTE_MIN_SPANS)
      .sort((a, b) => (b.recentOccurrenceCount - a.recentOccurrenceCount) || a.title.localeCompare(b.title)),
    [activities],
  )
  // Disarmed by closing the palette or leaving for the month view; an archived or deleted
  // activity drops out of the list and so disarms itself.
  const armedActivity = paletteOpen && view !== 'month' && armed
    ? paletteActivities.find((a) => a.id === armed.activityId) ?? null
    : null
  const armedTagIds = armedActivity ? paletteTagVariants(armedActivity)[armed!.variant] ?? [] : []

  // Arms a chip on its default tags; the armed chip steps to its next tag variant, past the last disarms.
  function tapPaletteChip(a: Activity) {
    if (armedActivity?.id !== a.id) { setArmed({ activityId: a.id, variant: 0 }); return }
    const next = armed!.variant + 1
    setArmed(next < paletteTagVariants(a).length ? { activityId: a.id, variant: next } : null)
  }

  useEffect(() => {
    if (!armedActivity) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) setArmed(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [armedActivity])

  const { data: rawEvents = [], isLoading } = useQuery({
    queryKey: ['events', 'calendar', fetchStart.toISOString(), fetchEnd.toISOString()],
    queryFn: () =>
      occurrencesApi.list({
        startFrom: fetchStart.toISOString(),
        endBefore: fetchEnd.toISOString(),
      }),
    // Keep the previous range on screen while the next one loads, so paging
    // days/weeks never blanks the grid behind the full-page spinner.
    placeholderData: keepPreviousData,
    enabled: view !== 'month',
  })

  // Month view: its own fetch over the whole weeks it draws. The months either side are
  // fetched too and drawn off-screen, so a swipe drags a filled neighbour into view.
  const monthKey = `${current.getFullYear()}-${current.getMonth()}`
  const monthCellsFor = (d: Date) => {
    const cells = monthGridDays(d)
    // With the past hidden this month opens on the current week.
    const thisMonth = d.getFullYear() === effectiveToday.getFullYear() && d.getMonth() === effectiveToday.getMonth()
    const from = startOfWeek(effectiveToday)
    return hidePast && thisMonth ? cells.filter((c) => c >= from) : cells
  }
  const monthCells = useMemo(() => monthCellsFor(current), [monthKey, hidePast, effectiveTodayMs])
  const prevMonthCells = useMemo(() => monthCellsFor(addMonths(current, -1)), [monthKey, hidePast, effectiveTodayMs])
  const nextMonthCells = useMemo(() => monthGridDays(addMonths(current, 1)), [monthKey])
  const { data: rawMonthEvents = [], isLoading: monthLoading } = useQuery({
    ...monthQuery(monthCells),
    placeholderData: keepPreviousData,
    enabled: view === 'month',
  })
  const { data: rawPrevMonthEvents = [] } = useQuery({ ...monthQuery(prevMonthCells), enabled: view === 'month' })
  const { data: rawNextMonthEvents = [] } = useQuery({ ...monthQuery(nextMonthCells), enabled: view === 'month' })
  // The filter applies to every query's result before anything else reads it, swipe ghosts included.
  const fetchedEvents = useMemo(() => filterOccurrences(rawEvents, filters).filter(ahead), [rawEvents, filters, ahead])
  const monthEvents = useMemo(() => filterOccurrences(rawMonthEvents, filters).filter(ahead), [rawMonthEvents, filters, ahead])
  const prevMonthEvents = useMemo(() => filterOccurrences(rawPrevMonthEvents, filters).filter(ahead), [rawPrevMonthEvents, filters, ahead])
  const nextMonthEvents = useMemo(() => filterOccurrences(rawNextMonthEvents, filters).filter(ahead), [rawNextMonthEvents, filters, ahead])
  // Everything but the swipe ghosts works on the visible range only.
  const events = useMemo(
    () => fetchedEvents.filter((o) => inDateRange(o, rangeStart.getTime(), rangeEnd.getTime())),
    [fetchedEvents, rangeStart.getTime(), rangeEnd.getTime()],
  )

  const { data: rawFloatingTasks = [] } = useQuery({
    queryKey: ['events', 'floating'],
    queryFn: () => occurrencesApi.list({ floating: true, status: 'pending' }),
    staleTime: 30 * 1000,
  })

  // The FLOAT row shows unplanned floating tasks, plus the lapsed ones below when the past is hidden.
  const undatedTasks = useMemo(
    () => filterOccurrences(rawFloatingTasks, filters).filter((o) => !o.isPlanned),
    [rawFloatingTasks, filters],
  )

  // Both tray rows are measured against *now*, never against the visible range:
  // paging a week forward must not turn this week's untouched tasks into a red Due
  // row, and Soon means "still ahead of you", not "after whatever week you opened".
  const overdueCutoff = effectiveToday.toISOString()

  const { data: rawUpcomingDue = [] } = useQuery({
    queryKey: ['events', 'upcoming', overdueCutoff],
    queryFn: () => occurrencesApi.list({ startFrom: overdueCutoff, status: 'pending' }),
    staleTime: 30 * 1000,
    placeholderData: keepPreviousData,
  })

  // Pending due-type (no endAt) occurrences still ahead of today. Ones the current
  // view already draws as pins are dropped, so the row only carries off-screen work.
  const upcomingDueItems = useMemo(
    () =>
      filterOccurrences(rawUpcomingDue, filters)
        .filter((o) => ahead(o) && isDueOccurrence(o) && !o.isAllDay && new Date(o.startAt!).getTime() >= effectiveToday.getTime())
        .filter((o) => {
          const t = new Date(o.startAt!).getTime()
          return t < rangeStart.getTime() || t >= rangeEnd.getTime()
        })
        .sort((a, b) => new Date(a.startAt!).getTime() - new Date(b.startAt!).getTime()),
    [rawUpcomingDue, filters, ahead, effectiveToday.getTime(), rangeStart.getTime(), rangeEnd.getTime()],
  )

  // Stages are dated subtasks, usually of an occurrence well outside the visible range, so they
  // come from the unranged list (shared with the Daily Plan's cache entry).
  const { data: allOccurrences = [] } = useQuery({
    queryKey: ['events', 'all'],
    queryFn: () => occurrencesApi.list(),
    staleTime: 30 * 1000,
    placeholderData: keepPreviousData,
  })
  // A stage shows when its occurrence passes the filter.
  const stageSources = useMemo(() => filterOccurrences(allOccurrences, filters), [allOccurrences, filters])
  const lapsedTasks = useMemo(
    () => (hidePast ? stageSources.filter((o) => isLapsed(o, nowMs, effectiveTodayMs)) : []),
    [hidePast, stageSources, nowMs, effectiveTodayMs],
  )
  const floatingTasks = useMemo(() => [...lapsedTasks, ...undatedTasks], [lapsedTasks, undatedTasks])
  const stagesByDay = useCallback(
    (dayList: Date[]): Stage[][] => dayList.map((d) => stagesOn(stageSources, dayKey(d)).filter((s) => !s.subtask.isDone)),
    [stageSources],
  )

  const { data: rawPastPending = [] } = useQuery({
    queryKey: ['events', 'due-past', overdueCutoff],
    queryFn: () => occurrencesApi.list({ endBefore: overdueCutoff, status: 'pending' }),
    staleTime: 30 * 1000,
    placeholderData: keepPreviousData,
  })

  // Everything still pending that is dated before today, whatever its scheduling
  // state: all-day or timed, planned or not. The row's job is that nothing you never
  // finished can fall off the top of the calendar just because you paged forward, so
  // it deliberately does not consult isOverdue (which is false for planned items by
  // design - see DayMath.IsOverdue). Ones the current view already draws are dropped,
  // so the row only ever carries what would otherwise be off-screen.
  const overduePastItems = useMemo(
    () =>
      (hidePast ? [] : filterOccurrences(rawPastPending, filters))
        .filter((o) => dueRowRef(o) !== null)
        .filter((o) => {
          const t = new Date(dueRowRef(o)!).getTime()
          return t < rangeStart.getTime() || t >= rangeEnd.getTime()
        })
        .sort((a, b) => new Date(dueRowRef(b)!).getTime() - new Date(dueRowRef(a)!).getTime()),
    [rawPastPending, hidePast, filters, rangeStart.getTime(), rangeEnd.getTime()],
  )

  // Scroll to current time once the grid first becomes visible. Gated on
  // isLoading rather than mount: on a true first load the scroll container
  // doesn't exist yet (the spinner renders in its place), so a mount-only
  // effect silently no-ops until a later, cache-warm visit.
  const hasScrolledToNowRef = useRef(false)
  useEffect(() => {
    if (hasScrolledToNowRef.current || isLoading || !scrollRef.current) return
    const now = new Date()
    const todayIdx = days.findIndex((d) => isSameDay(d, effectiveToday))
    const px = scaleFor(todayIdx < 0 ? 0 : todayIdx).toPx(now.getHours() * 60 + now.getMinutes())
    const top = Math.max(0, px - 200)
    scrollRef.current.scrollTop = top
    setScrollTop(top)
    hasScrolledToNowRef.current = true
  }, [isLoading, view === 'month'])

  useEffect(() => {
    sessionStorage.setItem('loom-calendar-date', formatDateInput(current))
  }, [current])

  useEffect(() => {
    if (!datePopOpen) return
    function close(e: MouseEvent) {
      const t = e.target as Element
      // The date picker's panel is portalled to body, outside the popover.
      if (t.closest?.('[data-date-picker-panel]')) return
      if (datePopRef.current && !datePopRef.current.contains(t)) setDatePopOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [datePopOpen])

  // A long-press in the Android WebView triggers the native context-menu /
  // text-selection gesture, which steals the pointer (pointercancel) before our
  // long-press timer fires. Suppressing contextmenu inside the calendar area
  // keeps the pointer stream alive so hold-to-resize and hold-to-drag work.
  useEffect(() => {
    function onContextMenu(e: Event) {
      if (scrollRef.current?.contains(e.target as Node)) e.preventDefault()
    }
    document.addEventListener('contextmenu', onContextMenu)
    return () => document.removeEventListener('contextmenu', onContextMenu)
  }, [])

  // Ctrl+wheel zoom (desktop)
  useEffect(() => {
    function onWheel(e: WheelEvent) {
      if (!e.ctrlKey) return
      if (!scrollRef.current?.contains(e.target as Node)) return
      e.preventDefault()
      const old = hourPxRef.current
      const delta = e.deltaY > 0 ? -8 : 8
      const next = Math.min(MAX_HOUR_PX, Math.max(MIN_HOUR_PX, old + delta))
      if (next === old) return
      captureAnchor(e.clientX, e.clientY)
      hourPxRef.current = next
      setHourPx(next)
      localStorage.setItem('loom-calendar-zoom', String(next))
    }
    window.addEventListener('wheel', onWheel, { passive: false })
    return () => window.removeEventListener('wheel', onWheel)
  }, [])

  // Pinch-to-zoom (mobile)
  useEffect(() => {
    const ptrs = new Map<number, { x: number; y: number }>()
    let lastDist = 0

    function onDown(e: PointerEvent) {
      if (!scrollRef.current?.contains(e.target as Node)) return
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (ptrs.size === 2) {
        const press = touchPressRef.current
        if (press && press.pointerId !== e.pointerId && ptrs.has(press.pointerId) && press.armCopy(e.clientX, e.clientY)) {
          copyGestureRef.current = true
          return
        }
        const [a, b] = [...ptrs.values()]
        lastDist = Math.hypot(a.x - b.x, a.y - b.y)
        pinchActiveRef.current = true
        swipeRef.current = null
        if (pendingTouchRef.current) {
          clearTimeout(pendingTouchRef.current.timer)
          pendingTouchRef.current = null
        }
      }
    }

    function onMove(e: PointerEvent) {
      if (!ptrs.has(e.pointerId)) return
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (copyGestureRef.current || ptrs.size !== 2 || lastDist === 0) return
      const [a, b] = [...ptrs.values()]
      const newDist = Math.hypot(a.x - b.x, a.y - b.y)
      const ratio = newDist / lastDist
      lastDist = newDist
      if (Math.abs(ratio - 1) < 0.005) return
      const old = hourPxRef.current
      const next = Math.min(MAX_HOUR_PX, Math.max(MIN_HOUR_PX, Math.round(old * ratio)))
      if (next === old) return
      const pts = [...ptrs.values()]
      captureAnchor((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2)
      hourPxRef.current = next
      setHourPx(next)
      localStorage.setItem('loom-calendar-zoom', String(next))
    }

    function onUp(e: PointerEvent) {
      ptrs.delete(e.pointerId)
      if (ptrs.size < 2) lastDist = 0
      if (ptrs.size === 0) {
        pinchActiveRef.current = false
        copyGestureRef.current = false
      }
    }

    // Capture phase: event blocks and resize handles stopPropagation() on
    // pointerdown for their own drag handling, which silences bubble-phase
    // window listeners — a pinch with a finger starting on an event was never
    // tracked. Capture runs before any of that.
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onUp, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onUp, true)
    }
  }, [])

  function fireNav(dir: 'forward' | 'back') {
    if (navDirTimerRef.current) clearTimeout(navDirTimerRef.current)
    setNavDir(dir)
    setNavCount((c) => c + 1)
    navDirTimerRef.current = setTimeout(() => setNavDir(null), 400)
  }

  // ── Swipe paging ─────────────────────────────────────────────────────────
  // While a horizontal swipe is down, every SwipeTrack is translated straight from
  // the pointer stream - no React render per move. On release the tracks animate to
  // a whole day and `current` is committed in the same frame the transform drops,
  // so the landed view is exactly what the ghost columns were showing.

  const swipeTracksRef = useRef(new Set<HTMLDivElement>())
  const registerSwipeTrack = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    swipeTracksRef.current.add(el)
    return () => { swipeTracksRef.current.delete(el) }
  }, [])
  const [swipeGhosts, setSwipeGhosts] = useState(false)
  const swipeGhostTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const swipeSettleRef = useRef<{ rafId: number; finish: () => void } | null>(null)

  function setSwipeOffset(px: number) {
    for (const el of swipeTracksRef.current) {
      const track = el.firstElementChild as HTMLElement | null
      // Clipped only while it moves: at rest the first column's now-dot may overhang the gutter.
      el.style.overflowX = px === 0 ? '' : 'clip'
      el.toggleAttribute('data-swiping', px !== 0)
      if (track) track.style.transform = px === 0 ? '' : `translate3d(${px}px,0,0)`
    }
  }

  function settleSwipe(fromPx: number, deltaDays: number, colWidth: number) {
    const toPx = -deltaDays * colWidth
    const duration = Math.min(280, Math.max(120, Math.abs(toPx - fromPx) * 0.6))
    const t0 = performance.now()
    function finish() {
      if (swipeSettleRef.current) cancelAnimationFrame(swipeSettleRef.current.rafId)
      swipeSettleRef.current = null
      if (deltaDays !== 0) flushSync(() => setCurrent((d) => addDays(d, deltaDays)))
      setSwipeOffset(0)
      if (swipeGhostTimerRef.current) clearTimeout(swipeGhostTimerRef.current)
      swipeGhostTimerRef.current = setTimeout(() => setSwipeGhosts(false), 1500)
    }
    function step(now: number) {
      const p = Math.min(1, (now - t0) / duration)
      if (p >= 1) { finish(); return }
      setSwipeOffset(fromPx + (toPx - fromPx) * (1 - Math.pow(1 - p, 3)))
      swipeSettleRef.current = { rafId: requestAnimationFrame(step), finish }
    }
    swipeSettleRef.current = { rafId: requestAnimationFrame(step), finish }
  }

  // A finger landing on a settling grid lands it at once, so the new gesture
  // reads the committed view.
  useEffect(() => {
    function onDown() { swipeSettleRef.current?.finish() }
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      if (swipeSettleRef.current) cancelAnimationFrame(swipeSettleRef.current.rafId)
      if (swipeGhostTimerRef.current) clearTimeout(swipeGhostTimerRef.current)
    }
  }, [])

  /** A touch has latched horizontal (on the grid or on an event): follow it until it lifts. */
  function beginSwipe(pointerId: number, startX: number) {
    swipeSettleRef.current?.finish()
    const width = gridRef.current?.getBoundingClientRect().width ?? 0
    if (width <= 0) return
    const pageDays = days.length
    const colWidth = width / pageDays
    const latched = swipeRef.current
    if (swipeGhostTimerRef.current) clearTimeout(swipeGhostTimerRef.current)
    setSwipeGhosts(true)
    let engagedDir = 0
    let offset = 0
    const samples: SwipeSample[] = []

    function cleanup() {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('pointerup', onUp, true)
      window.removeEventListener('pointercancel', onCancel, true)
      // Deferred: the grid's own pointerup still reads the latch to tell a swipe from a tap.
      setTimeout(() => { if (swipeRef.current === latched) swipeRef.current = null })
    }

    function onMove(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      // Something else took the gesture: a pinch, or a long-press that armed a drag.
      if (pinchActiveRef.current || dragRef.current?.isDrag || swipeRef.current !== latched) {
        cleanup()
        if (engagedDir !== 0) settleSwipe(offset, 0, colWidth)
        return
      }
      const dx = e.clientX - startX
      if (engagedDir === 0) {
        if (Math.abs(dx) <= SWIPE_SLOP_PX) return
        engagedDir = Math.sign(dx)
        if (pendingTouchRef.current) {
          clearTimeout(pendingTouchRef.current.timer)
          pendingTouchRef.current = null
        }
      }
      offset = Math.max(-width, Math.min(width, daysBack * colWidth, dx - engagedDir * SWIPE_SLOP_PX))
      samples.push({ t: e.timeStamp, x: e.clientX })
      while (samples.length > 2 && e.timeStamp - samples[0].t > 200) samples.shift()
      setSwipeOffset(offset)
    }

    function release(velocity: number) {
      cleanup()
      if (engagedDir === 0) return
      settleSwipe(offset, Math.max(-daysBack, swipeSettleDays(offset, velocity, colWidth, pageDays)), colWidth)
    }

    function onUp(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      samples.push({ t: e.timeStamp, x: e.clientX })
      release(releaseVelocity(samples))
    }

    function onCancel(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      release(0)
    }

    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('pointerup', onUp, true)
    window.addEventListener('pointercancel', onCancel, true)
  }

  function prev() {
    fireNav('back')
    if (view === 'month') { setCurrent((d) => addMonths(d, -1)); return }
    const step = view === 'day' ? -1 : view === '3day' ? -3 : -7
    setCurrent((d) => addDays(d, step))
  }

  function next() {
    fireNav('forward')
    if (view === 'month') { setCurrent((d) => addMonths(d, 1)); return }
    const step = view === 'day' ? 1 : view === '3day' ? 3 : 7
    setCurrent((d) => addDays(d, step))
  }

  function prevDay() {
    fireNav('back')
    setCurrent((d) => addDays(d, -1))
  }

  function nextDay() {
    fireNav('forward')
    setCurrent((d) => addDays(d, 1))
  }

  function goToday() {
    setCurrent(view === 'week' ? weekStart(effectiveToday) : effectiveToday)
  }

  function toggleCompact() {
    // Nothing is under a pointer here, so the anchor falls back to the middle of
    // the visible grid - whatever the user was looking at stays where it was.
    captureAnchor(null, null)
    setCompact((c) => {
      localStorage.setItem('loom-calendar-compact', c ? '0' : '1')
      return !c
    })
  }

  function changeView(v: ViewMode) {
    setView(v)
    localStorage.setItem('loom-calendar-view', v)
    // Week always starts on the week boundary, so switching into it keeps the viewed day on screen.
    if (v === 'week') setCurrent((d) => weekStart(d))
  }

  // Mobile dial control: one button steps forward through the three ranges
  // instead of picking directly, so there's only one tap target to place.
  function cycleView() {
    const idx = VIEW_OPTIONS.findIndex((o) => o.value === view)
    changeView(VIEW_OPTIONS[(idx + 1) % VIEW_OPTIONS.length].value)
  }

  // ── Event move drag ──────────────────────────────────────────────────────

  function handleEventMoveStart(e: React.PointerEvent, event: Occurrence, topPx: number) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!event.startAt) return
    if (pinchActiveRef.current) return
    // The second finger of a two-finger copy lands on the block too; the first finger drives it.
    if (copyGestureRef.current) {
      e.stopPropagation()
      return
    }
    // Click suppression lasts until the next pointerdown: in the WebView the
    // click can arrive long after the gesture that set the flag (e.g. the finger
    // lifts well after a pointercancel), so a same-tick setTimeout(0) reset
    // would expire before the click it is meant to block.
    suppressClickRef.current = false
    const isDue = isDueOccurrence(event)
    // Short events render with a minimum height that extends the block below
    // the event's true end time. A pointer landing in that overflow zone falls
    // through to the grid (no stopPropagation) so drag-to-create still works in
    // the slot right after the event. Due pins are exempt: only their pill takes
    // pointers, and it has no span to overflow.
    if (!isDue) {
      const block = (e.target as Element).closest('[data-true-end-px]') as HTMLElement | null
      const trueEndPx = block ? parseFloat(block.dataset.trueEndPx ?? '') : NaN
      if (getYInGrid(e.clientY) >= trueEndPx) return
    }
    // Dismiss any active touch resize mode when interacting with an event body
    if (resizingEventId) {
      setResizingEventId(null)
      if (resizingEventId === event.id) {
        suppressClickRef.current = true
        return
      }
    }
    e.stopPropagation()

    const startMs = new Date(event.startAt!).getTime()
    const endMs = event.endAt ? new Date(event.endAt).getTime() : startMs
    const durationMs = endMs - startMs
    const isTouch = e.pointerType === 'touch'
    const pointerId = e.pointerId
    const startClientX = e.clientX
    const startClientY = e.clientY
    const gridY = getYInGrid(startClientY)
    const offsetPx = gridY - topPx
    let releasePress = () => {}

    function startDragging(armClientX: number, armClientY: number, copy = false) {
      eventMoveRef.current = { event, durationMs, offsetPx, isDragging: false, copy }
      // Dim the event immediately on touch to confirm long-press registered. A copy leaves
      // the original in place, so it stays undimmed.
      if (isTouch && !copy) setMovingEventId(event.id)
      if (!isTouch) document.body.style.cursor = 'grabbing'

      function onPointerMove(mv: PointerEvent) {
        if (isTouch && mv.pointerId !== pointerId) return
        if (!eventMoveRef.current) return
        // A second finger landed and started a pinch: abandon the move drag
        if (pinchActiveRef.current) {
          cleanup()
          eventMoveRef.current = null
          setMoveOverlay(null)
          setMovingEventId(null)
          return
        }
        if (!eventMoveRef.current.isDragging) {
          // Movement threshold distinguishes click/hold-and-release from a drag.
          // Touch measures from the arm position: fingers jitter a few px during
          // a hold, and without the threshold that jitter marked the gesture as
          // a drag, so releasing never entered resize mode.
          const dx = mv.clientX - armClientX
          const dy = mv.clientY - armClientY
          if (Math.abs(dx) + Math.abs(dy) < 8) return
          if (!isTouch) document.body.style.cursor = 'grabbing'
          // First, before any state is queued: the anchor has to be measured
          // against the grid as it stands now. Once the rows below are queued the
          // grid may already have moved, and in a compacted scale that shift spans
          // hours of compressed time - the captured minute would be far wrong.
          // The grab offset was measured inside the block, so it survives the
          // switch to the linear scale untouched (see the TimeScale notes).
          expandForDrag(mv.clientX, mv.clientY, true)
          eventMoveRef.current.isDragging = true
          if (!eventMoveRef.current.copy) setMovingEventId(event.id)
          setIsDraggingGridEvent(true)
        }
        // Check if pointer is hovering over a header drop zone
        const dropTarget = getDropTarget(mv.clientY)
        if (dropTarget !== dragDropTargetRef.current) {
          dragDropTargetRef.current = dropTarget
          setDragDropTarget(dropTarget)
        }
        if (dropTarget === 'allday') {
          const dayIdx = Math.max(0, Math.min(getDayIdxFromX(mv.clientX), days.length - 1))
          if (dayIdx !== dragDropDayIdxRef.current) {
            dragDropDayIdxRef.current = dayIdx
            setDragDropDayIdx(dayIdx)
          }
        }
        if (dropTarget) {
          setMoveOverlay(null)
          return
        }
        const curY = getYInGrid(mv.clientY)
        // Due pins are a single point in time — snap directly to cursor, no grab-offset
        const anchorY = isDue ? curY : Math.max(0, curY - eventMoveRef.current.offsetPx)
        const curDayIdx = Math.max(0, Math.min(getDayIdxFromX(mv.clientX), days.length - 1))
        const sc = scaleFor(curDayIdx)
        const startSnapped = isDue
          ? snapToGridDue(days[curDayIdx], anchorY, sc)
          : dragStartFor(days[curDayIdx], anchorY, sc, eventMoveRef.current.durationMs)
        const startMin = startSnapped.getHours() * 60 + startSnapped.getMinutes()
        const durationMin = eventMoveRef.current.durationMs / 60000
        setMoveOverlay({
          dayIdx: curDayIdx,
          topPx: isDue ? duePinTop(sc.toPx(startMin)) : sc.toPx(startMin),
          heightPx: isDue ? DUE_PIN_PX : Math.max((durationMin / 60) * sc.hourPx, MIN_EVENT_PX),
        })
        startAutoScroll(mv.clientX, mv.clientY)
      }

      // Collapsing is a state update, so the grid keeps its expanded geometry for
      // the rest of the handler that called this - the drop still reads true 0-24
      // coordinates.
      function cleanup(cx?: number, cy?: number) {
        releasePress()
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerUp)
        window.removeEventListener('pointercancel', onPointerCancel)
        dragDropTargetRef.current = null
        dragDropDayIdxRef.current = null
        setDragDropTarget(null)
        setDragDropDayIdx(null)
        setIsDraggingGridEvent(false)
        document.body.style.cursor = ''
        stopAutoScroll()
        collapseAfterDrag(cx, cy, true)
      }

      function onPointerUp(mu: PointerEvent) {
        if (isTouch && mu.pointerId !== pointerId) return
        const capturedDropTarget = dragDropTargetRef.current
        cleanup(mu.clientX, mu.clientY)
        if (!eventMoveRef.current) return
        const { event: ev, durationMs: dur, offsetPx: off, isDragging, copy: copyArmed } = eventMoveRef.current
        eventMoveRef.current = null
        setMoveOverlay(null)
        setMovingEventId(null)
        // A pinch consumed this gesture: don't enter resize mode or reschedule
        if (pinchActiveRef.current) return
        if (!isDragging) {
          // Two fingers that never moved: nothing to copy, and no resize mode either.
          if (copyArmed) {
            suppressClickRef.current = true
            return
          }
          // Hold-and-release without drag: enter resize mode (touch only; mouse uses hover handles)
          if (isTouch) {
            suppressClickRef.current = true
            setResizingEventId(ev.id)
          }
          return
        }
        suppressClickRef.current = true
        const copy = copyArmed || (mu.ctrlKey && !isTouch)
        if (capturedDropTarget === 'float') {
          makeEventFloat(ev, copy)
          return
        }
        if (capturedDropTarget === 'allday') {
          const dropDayIdx = Math.max(0, Math.min(getDayIdxFromX(mu.clientX), days.length - 1))
          makeEventAllDay(ev, days[dropDayIdx], copy)
          return
        }
        const curY = getYInGrid(mu.clientY)
        const anchorY = isDue ? curY : Math.max(0, curY - off)
        const curDayIdx = Math.max(0, Math.min(getDayIdxFromX(mu.clientX), days.length - 1))
        const newStart = isDue
          ? snapToGridDue(days[curDayIdx], anchorY, scaleFor(curDayIdx))
          : dragStartFor(days[curDayIdx], anchorY, scaleFor(curDayIdx), dur)
        const newEnd = new Date(newStart.getTime() + dur)
        const origStartMs = new Date(ev.startAt!).getTime()
        if (newStart.getTime() === origStartMs) return
        rescheduleEvent(ev, newStart, newEnd, copy)
      }

      function onPointerCancel(pc: PointerEvent) {
        if (isTouch && pc.pointerId !== pointerId) return
        // Capture isDragging before nulling the ref — Capacitor/Android can fire
        // pointercancel after the long-press timer (late native gesture recognition).
        // If no movement occurred, treat it the same as onEarlyCancel: enter resize mode.
        const wasDragging = eventMoveRef.current?.isDragging ?? false
        const wasCopy = eventMoveRef.current?.copy ?? false
        cleanup(pc.clientX, pc.clientY)
        eventMoveRef.current = null
        setMoveOverlay(null)
        setMovingEventId(null)
        if (isTouch && !wasDragging && !wasCopy) {
          suppressClickRef.current = true
          setResizingEventId(event.id)
        }
      }

      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onPointerCancel)
    }

    if (isTouch) {
      // Long-press (350ms) before drag activates, so normal taps/scrolls still work.
      // 350ms deliberately undercuts the Android WebView's ~400ms native long-press
      // recognizer: in the Capacitor app the native gesture would otherwise steal
      // the pointer (pointercancel) before the timer fires. The grid-level
      // contextmenu suppression (see effect above) blocks most of those takeovers;
      // onEarlyCancel below is the fallback for the ones that still get through.
      let lastClientX = startClientX
      let lastClientY = startClientY
      const pressedAt = Date.now()
      let timer: ReturnType<typeof setTimeout>
      let early = true

      // A second finger turns the press into a copy: at once during the hold if it lands on
      // this block (with some slack, fingertips are wider than a short block), or anywhere once
      // the drag is armed. An archived activity takes no copies, so its second finger pinches.
      const press = {
        pointerId,
        armCopy: (x: number, y: number) => {
          if (event.activity.isArchived) return false
          const move = eventMoveRef.current
          if (!early) {
            if (move?.event.id !== event.id) return false
            move.copy = true
            setMovingEventId(null)
          } else {
            const slack = 24
            const onBlock = [...document.querySelectorAll(`[data-event-id="${event.id}"]`)].some((el) => {
              const r = el.getBoundingClientRect()
              return x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack
            })
            if (!onBlock) return false
            cancelEarly()
            startDragging(lastClientX, lastClientY, true)
          }
          if (navigator.vibrate) navigator.vibrate(30)
          return true
        },
      }
      releasePress = () => { if (touchPressRef.current === press) touchPressRef.current = null }
      touchPressRef.current = press

      function cancelEarly() {
        early = false
        clearTimeout(timer)
        window.removeEventListener('pointermove', onEarlyMove)
        window.removeEventListener('pointerup', onEarlyUp)
        window.removeEventListener('pointercancel', onEarlyCancel)
      }

      function onEarlyMove(mv: PointerEvent) {
        if (mv.pointerId !== pointerId) return
        lastClientX = mv.clientX
        lastClientY = mv.clientY
        const dx = mv.clientX - startClientX
        const dy = mv.clientY - startClientY
        // Fingers drift during a hold on a real touchscreen; only movement past
        // 15px counts as scroll/swipe intent and kills the long-press.
        if (Math.sqrt(dx * dx + dy * dy) > 15) {
          cancelEarly()
          releasePress()
          if (Math.abs(dx) > Math.abs(dy)) {
            swipeRef.current = { direction: 'horizontal', startX: startClientX }
            beginSwipe(pointerId, startClientX)
          }
        }
      }

      function onEarlyUp(up: PointerEvent) {
        if (up.pointerId !== pointerId) return
        cancelEarly()
        releasePress()
      }

      function onEarlyCancel(pc: PointerEvent) {
        if (pc.pointerId !== pointerId) return
        cancelEarly()
        releasePress()
        // A cancel landing here had under 15px of drift (more already removed
        // this listener), so classify by hold time: the WebView claims a pan-y
        // scroll within its touch slop almost immediately, while its native
        // long-press recognizer cancels only after ~400ms. Treat a late cancel
        // as a successful long-press and enter resize mode directly.
        if (Date.now() - pressedAt < 250) return
        if (navigator.vibrate) navigator.vibrate(30)
        suppressClickRef.current = true
        setResizingEventId(event.id)
      }

      window.addEventListener('pointermove', onEarlyMove)
      window.addEventListener('pointerup', onEarlyUp)
      window.addEventListener('pointercancel', onEarlyCancel)

      timer = setTimeout(() => {
        early = false
        window.removeEventListener('pointermove', onEarlyMove)
        window.removeEventListener('pointerup', onEarlyUp)
        window.removeEventListener('pointercancel', onEarlyCancel)
        // A second finger started a pinch during the hold: don't arm the drag
        if (pinchActiveRef.current) {
          releasePress()
          return
        }
        if (navigator.vibrate) navigator.vibrate(30)
        startDragging(lastClientX, lastClientY)
      }, 350)
    } else {
      startDragging(startClientX, startClientY)
    }
  }

  function getDropTarget(clientY: number): 'float' | 'allday' | null {
    const floatRect = floatRowRef.current?.getBoundingClientRect()
    if (floatRect && clientY >= floatRect.top && clientY <= floatRect.bottom) return 'float'
    const allDayRect = allDayRowRef.current?.getBoundingClientRect()
    if (allDayRect && clientY >= allDayRect.top && clientY <= allDayRect.bottom) return 'allday'
    return null
  }

  function handleAllDayPillMoveStart(e: FloatingDragInfo & { button?: number; stopPropagation?: () => void }, event: Occurrence, onDrop?: (ev: Occurrence, start: Date, end: Date, copy?: boolean) => void) {
    if (e.pointerType === 'mouse' && (e.button ?? 0) !== 0) return
    e.stopPropagation?.()
    suppressClickRef.current = false

    // All-day events also have endAt null, so check isAllDay before treating as a due pin
    const isDue = !event.isAllDay && isDueOccurrence(event)
    const durationMs = PILL_DROP_MINUTES * 60 * 1000
    const pointerId = e.pointerId
    const isTouch = e.pointerType === 'touch'
    const startClientX = e.clientX
    const startClientY = e.clientY
    let isDragging = false
    setPendingAllDayDragId(event.id)

    function isInGrid(clientY: number) {
      if (!gridRef.current) return false
      return clientY >= gridRef.current.getBoundingClientRect().top
    }

    function onPointerMove(mv: PointerEvent) {
      if (isTouch && mv.pointerId !== pointerId) return
      if (!isDragging) {
        const dx = mv.clientX - startClientX
        const dy = mv.clientY - startClientY
        if (Math.abs(dx) + Math.abs(dy) < 8) return
        isDragging = true
        allDayDragActiveRef.current = true
        setMovingEventId(event.id)
        setIsDraggingPill(true)
        if (!isTouch) document.body.style.cursor = 'grabbing'
        expandForDrag(mv.clientX, mv.clientY, true)
      }

      const curDayIdx = Math.max(0, Math.min(getDayIdxFromX(mv.clientX), days.length - 1))
      allDayDragStateRef.current = { curDayIdx, isDue }

      const dropTarget = getDropTarget(mv.clientY)
      if (dropTarget !== dragDropTargetRef.current) {
        dragDropTargetRef.current = dropTarget
        setDragDropTarget(dropTarget)
      }
      if (dropTarget === 'allday') {
        const di = Math.max(0, Math.min(getDayIdxFromX(mv.clientX), days.length - 1))
        if (di !== dragDropDayIdxRef.current) {
          dragDropDayIdxRef.current = di
          setDragDropDayIdx(di)
        }
      }

      if (dropTarget) {
        setMoveOverlay(null)
        stopAutoScroll()
      } else if (isInGrid(mv.clientY)) {
        const curY = getYInGrid(mv.clientY)
        const sc = scaleFor(curDayIdx)
        const startSnapped = isDue
          ? snapToGridDue(days[curDayIdx], curY, sc)
          : dragStartFor(days[curDayIdx], curY, sc, durationMs)
        const startMin = startSnapped.getHours() * 60 + startSnapped.getMinutes()
        setMoveOverlay({
          dayIdx: curDayIdx,
          topPx: isDue ? duePinTop(sc.toPx(startMin)) : sc.toPx(startMin),
          heightPx: isDue ? DUE_PIN_PX : Math.max((PILL_DROP_MINUTES / 60) * sc.hourPx, MIN_EVENT_PX),
        })
        startAutoScroll(mv.clientX, mv.clientY)
      } else {
        setMoveOverlay(null)
        stopAutoScroll()
      }
    }

    function cleanup(cx?: number, cy?: number) {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      allDayDragActiveRef.current = false
      allDayDragStateRef.current = null
      document.body.style.cursor = ''
      stopAutoScroll()
      collapseAfterDrag(cx, cy, true)
      setPendingAllDayDragId(null)
      dragDropTargetRef.current = null
      dragDropDayIdxRef.current = null
      setDragDropTarget(null)
      setDragDropDayIdx(null)
      setIsDraggingPill(false)
    }

    function onPointerUp(mu: PointerEvent) {
      if (isTouch && mu.pointerId !== pointerId) return
      const capturedDropTarget = dragDropTargetRef.current
      const capturedDropDayIdx = dragDropDayIdxRef.current
      cleanup(mu.clientX, mu.clientY)
      setMoveOverlay(null)
      setMovingEventId(null)
      if (!isDragging) return
      suppressClickRef.current = true
      const copy = mu.ctrlKey && !isTouch
      if (capturedDropTarget === 'float') {
        // A lapsed pill let go on its own row keeps its dates.
        if (!copy && lapsedTasks.some((o) => o.id === event.id)) return
        makeEventFloat(event, copy)
        return
      }
      if (capturedDropTarget === 'allday') {
        const dropDayIdx = capturedDropDayIdx ?? Math.max(0, Math.min(getDayIdxFromX(mu.clientX), days.length - 1))
        makeEventAllDay(event, days[dropDayIdx], copy)
        return
      }
      if (!isInGrid(mu.clientY)) return
      const curDayIdx = Math.max(0, Math.min(getDayIdxFromX(mu.clientX), days.length - 1))
      const newStart = isDue
        ? snapToGridDue(days[curDayIdx], getYInGrid(mu.clientY), scaleFor(curDayIdx))
        : dragStartFor(days[curDayIdx], getYInGrid(mu.clientY), scaleFor(curDayIdx), durationMs)
      const newEnd = new Date(newStart.getTime() + durationMs)
      ;(onDrop ?? rescheduleFromAllDay)(event, newStart, newEnd, copy)
    }

    function onPointerCancel(pc: PointerEvent) {
      if (isTouch && pc.pointerId !== pointerId) return
      cleanup(pc.clientX, pc.clientY)
      setMoveOverlay(null)
      setMovingEventId(null)
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
  }

  // ── Event resize drag ──────────────────────────────────────────────────────

  function handleResizeStart(e: React.PointerEvent, event: Occurrence, side: 'top' | 'bottom') {
    if (!event.startAt) return
    e.stopPropagation()

    const origStartMs = new Date(event.startAt).getTime()
    const origEndMs = event.endAt ? new Date(event.endAt).getTime() : origStartMs + 15 * 60 * 1000

    resizeDragActiveRef.current = true
    resizeStateRef.current = { origStartMs, origEndMs, side }
    document.body.style.cursor = 'ns-resize'
    // Pressing a resize handle is already the commitment - there is no threshold
    // to wait for and no other gesture it could turn into.
    expandForDrag(e.clientX, e.clientY)

    function overlayForPointer(clientX: number, clientY: number): Map<number, { topPx: number; heightPx: number }> {
      const curDayIdx = Math.max(0, Math.min(getDayIdxFromX(clientX), days.length - 1))
      const snappedMs = snapToGrid(days[curDayIdx], getYInGrid(clientY), scaleFor(curDayIdx)).getTime()
      if (side === 'top') {
        return computeResizeOverlays(Math.min(snappedMs, origEndMs - 15 * 60 * 1000), origEndMs)
      } else {
        return computeResizeOverlays(origStartMs, Math.max(snappedMs, origStartMs + 15 * 60 * 1000))
      }
    }

    function onPointerMove(mv: PointerEvent) {
      // A second finger landed and started a pinch: abandon the resize drag
      if (pinchActiveRef.current) {
        cleanup()
        setResizeOverlay(new Map())
        return
      }
      setResizeOverlay(overlayForPointer(mv.clientX, mv.clientY))
      startAutoScroll(mv.clientX, mv.clientY)
    }

    function cleanup(cx?: number, cy?: number) {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      resizeDragActiveRef.current = false
      resizeStateRef.current = null
      document.body.style.cursor = ''
      stopAutoScroll()
      collapseAfterDrag(cx, cy)
    }

    function onPointerUp(mu: PointerEvent) {
      cleanup(mu.clientX, mu.clientY)
      setResizeOverlay(new Map())

      const curDayIdx = Math.max(0, Math.min(getDayIdxFromX(mu.clientX), days.length - 1))
      const curDay = days[curDayIdx]
      const snappedMs = snapToGrid(curDay, getYInGrid(mu.clientY), scaleFor(curDayIdx)).getTime()

      let newStart: Date
      let newEnd: Date

      if (side === 'top') {
        newStart = new Date(Math.min(snappedMs, origEndMs - 15 * 60 * 1000))
        newEnd = new Date(origEndMs)
      } else {
        newStart = new Date(origStartMs)
        newEnd = new Date(Math.max(snappedMs, origStartMs + 15 * 60 * 1000))
      }

      if (newStart.getTime() !== origStartMs || newEnd.getTime() !== origEndMs) {
        rescheduleEvent(event, newStart, newEnd)
      }
    }

    function onPointerCancel() {
      cleanup()
      setResizeOverlay(new Map())
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
  }

  // ── Grid drag helpers ────────────────────────────────────────────────────

  function getDayIdxFromX(clientX: number): number {
    if (!gridRef.current) return 0
    const rect = gridRef.current.getBoundingClientRect()
    const colWidth = rect.width / days.length
    return Math.max(0, Math.min(Math.floor((clientX - rect.left) / colWidth), days.length - 1))
  }

  function getYInGrid(clientY: number): number {
    if (!gridRef.current) return 0
    const rect = gridRef.current.getBoundingClientRect()
    return Math.max(0, Math.min(clientY - rect.top, gridHeightRef.current - 1))
  }

  // ── Scale switching ──────────────────────────────────────────────────────

  function scaleFor(dayIdx: number): TimeScale {
    const scs = scalesRef.current
    if (scs.length === 0) return linearScale(hourPxRef.current)
    return scs[Math.max(0, Math.min(dayIdx, scs.length - 1))]
  }

  /**
   * Column index from an x coordinate, off the refs only. getDayIdxFromX closes
   * over `days`, which goes stale in the mount-once wheel and pinch listeners.
   */
  function dayIdxFromXRef(clientX: number): number {
    const rect = gridRef.current?.getBoundingClientRect()
    const n = scalesRef.current.length
    if (!rect || n === 0) return 0
    return Math.max(0, Math.min(Math.floor((clientX - rect.left) / (rect.width / n)), n - 1))
  }

  /**
   * Records what the view should keep still across the next scale change. A
   * pointer outside the scroll area has no position worth holding - a pill being
   * dragged in from the header row is nowhere near the grid - so the middle of
   * the visible grid stands in for it.
   */
  function captureAnchor(clientX: number | null, clientY: number | null) {
    // Cleared first: a capture that can't measure must not leave an older anchor
    // behind for the next scale change to apply to the wrong thing.
    anchorRef.current = null
    const grid = gridRef.current
    const scroll = scrollRef.current
    if (!grid || !scroll || scalesRef.current.length === 0) return
    const scrollRect = scroll.getBoundingClientRect()
    const viewportY =
      clientY != null && clientY > scrollRect.top && clientY < scrollRect.bottom
        ? clientY
        : (scrollRect.top + scrollRect.bottom) / 2
    const dayIdx = clientX != null ? dayIdxFromXRef(clientX) : 0
    anchorRef.current = {
      dayIdx,
      min: scaleFor(dayIdx).toMin(viewportY - grid.getBoundingClientRect().top),
      viewportY,
      at: performance.now(),
    }
  }

  /**
   * Puts the grid back on the linear 0-24 scale for the duration of a drag.
   * Synchronous: the caller reads grid coordinates on the very next line, so the
   * new layout and the corrected scroll position both have to be in place first.
   */
  /**
   * `revealsRows` is for the gestures that show the FLOAT / all-day rows above the
   * grid - moving a block, dragging a pill. Those shift the grid down by the rows'
   * height on their own, so they need anchoring even when compact is off and the
   * scale is not changing at all. Gestures that change nothing must not anchor:
   * the anchor would sit unconsumed and be applied by some later render instead.
   */
  function expandForDrag(clientX: number | null, clientY: number | null, revealsRows = false) {
    if (!compactRef.current && !revealsRows) return
    captureAnchor(clientX, clientY)
    if (!compactRef.current || dragExpandedRef.current) return
    dragExpandedRef.current = true
    flushSync(() => setDragExpanded(true))
  }

  function collapseAfterDrag(clientX?: number, clientY?: number, revealsRows = false) {
    if (!dragExpandedRef.current && !revealsRows) return
    captureAnchor(clientX ?? null, clientY ?? null)
    if (!dragExpandedRef.current) return
    dragExpandedRef.current = false
    setDragExpanded(false)
  }

  function computeOverlays(
    startDayIdx: number,
    startY: number,
    endDayIdx: number,
    endY: number,
  ): Map<number, { topPx: number; heightPx: number }> {
    const minIdx = Math.min(startDayIdx, endDayIdx)
    const maxIdx = Math.max(startDayIdx, endDayIdx)
    const result = new Map<number, { topPx: number; heightPx: number }>()
    for (let i = minIdx; i <= maxIdx; i++) {
      const sc = scaleFor(i)
      const hp = sc.hourPx
      if (startDayIdx === endDayIdx) {
        const topY = Math.min(startY, endY)
        const botY = Math.max(startY, endY)
        const s = snapToGrid(days[i], topY, sc)
        const en = snapToGrid(days[i], botY, sc)
        const dayStartMs = sod(days[i]).getTime()
        const topPx = sc.toPx(wallMinute(s.getTime(), dayStartMs))
        const endPx = sc.toPx(wallMinute(en.getTime(), dayStartMs))
        result.set(i, { topPx, heightPx: Math.max(endPx - topPx, hp / 4) })
      } else if (i === minIdx) {
        const anchorY = startDayIdx < endDayIdx ? startY : endY
        const s = snapToGrid(days[i], anchorY, sc)
        const topPx = sc.toPx(s.getHours() * 60 + s.getMinutes())
        result.set(i, { topPx, heightPx: sc.totalPx - topPx })
      } else if (i === maxIdx) {
        const anchorY = startDayIdx > endDayIdx ? startY : endY
        const en = snapToGrid(days[i], anchorY, sc)
        const endPx = sc.toPx(en.getHours() * 60 + en.getMinutes())
        result.set(i, { topPx: 0, heightPx: Math.max(endPx, hp / 4) })
      } else {
        result.set(i, { topPx: 0, heightPx: sc.totalPx })
      }
    }
    return result
  }

  function computeResizeOverlays(startMs: number, endMs: number): Map<number, { topPx: number; heightPx: number }> {
    const result = new Map<number, { topPx: number; heightPx: number }>()
    for (let i = 0; i < days.length; i++) {
      const dayStartMs = sod(days[i]).getTime()
      const dayEndMs = eodMs(dayStartMs)
      if (endMs <= dayStartMs || startMs >= dayEndMs) continue
      const segStartMs = Math.max(startMs, dayStartMs)
      const segEndMs = Math.min(endMs, dayEndMs)
      const startMin = wallMinute(segStartMs, dayStartMs)
      const endMin = wallMinute(segEndMs, dayStartMs)
      const sc = scaleFor(i)
      result.set(i, {
        topPx: sc.toPx(startMin),
        heightPx: Math.max(((endMin - startMin) / 60) * sc.hourPx, MIN_EVENT_PX),
      })
    }
    return result
  }

  function handleGridMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    // mousedown bubbles independently of pointerdown, so an event-move or resize
    // that already started via pointerdown would run concurrently. Bail out early.
    if (eventMoveRef.current || resizeDragActiveRef.current || allDayDragActiveRef.current) return
    const startedOnBlock = !!(e.target as Element).closest('button')
    if (startedOnBlock) {
      // Same minimum-height overflow carve-out as handleGridPointerDown: below
      // the event's true end the press belongs to the grid, not the event.
      const block = (e.target as Element).closest('[data-true-end-px]') as HTMLElement | null
      const trueEndPx = block ? parseFloat(block.dataset.trueEndPx ?? '99999') : 99999
      if (getYInGrid(e.clientY) < trueEndPx) return
    }
    if (e.button !== 0) return
    const dayIdx = getDayIdxFromX(e.clientX)
    const y = getYInGrid(e.clientY)
    dragRef.current = {
      startDayIdx: dayIdx,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startY: y,
      startMin: scaleFor(dayIdx).toMin(y),
      isDrag: false,
    }

    function onMouseMove(mv: MouseEvent) {
      if (!dragRef.current) return
      const dx = mv.clientX - dragRef.current.startClientX
      const dy = mv.clientY - dragRef.current.startClientY
      if (!dragRef.current.isDrag && Math.abs(dx) + Math.abs(dy) < 8) return
      if (!dragRef.current.isDrag) {
        // Expanding moves the press's own pixel, so re-derive it from the minute.
        // Waiting for the threshold keeps a plain click - which creates in place -
        // from flickering the whole grid open and shut.
        expandForDrag(mv.clientX, mv.clientY)
        dragRef.current.startY = scaleFor(dragRef.current.startDayIdx).toPx(dragRef.current.startMin)
      }
      dragRef.current.isDrag = true
      const endDayIdx = getDayIdxFromX(mv.clientX)
      const endY = getYInGrid(mv.clientY)
      setDragOverlays(computeOverlays(dragRef.current.startDayIdx, dragRef.current.startY, endDayIdx, endY))
      showHoverLineAt(mv.clientX, mv.clientY)
    }

    function onMouseUp(mu: MouseEvent) {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      if (!dragRef.current) return
      const { startDayIdx, startY, isDrag } = dragRef.current
      dragRef.current = null
      setDragOverlays(new Map())
      if (!isDrag) {
        // A press with no drag creates a default-length occurrence there. Skipped on an event's
        // overflow zone, where the browser's click is about to open that event instead, and for a
        // touch, which reaches this handler again as a compatibility mouse event: that press has
        // already been judged, more carefully, in handleGridPointerUp.
        if (!startedOnBlock && lastPointerTypeRef.current === 'mouse') openCreateAt(startDayIdx, startY)
        return
      }
      // Drags can now start on an event's overflow zone; swallow the click the
      // browser fires on the underlying button so the detail modal doesn't open.
      suppressClickRef.current = true

      const endDayIdx = getDayIdxFromX(mu.clientX)
      const endY = getYInGrid(mu.clientY)

      let startDate: Date
      let endDate: Date
      if (startDayIdx < endDayIdx) {
        startDate = snapToGrid(days[startDayIdx], startY, scaleFor(startDayIdx))
        endDate = snapToGrid(days[endDayIdx], endY, scaleFor(endDayIdx))
      } else if (startDayIdx > endDayIdx) {
        startDate = snapToGrid(days[endDayIdx], endY, scaleFor(endDayIdx))
        endDate = snapToGrid(days[startDayIdx], startY, scaleFor(startDayIdx))
      } else {
        const sc = scaleFor(startDayIdx)
        startDate = snapToGrid(days[startDayIdx], Math.min(startY, endY), sc)
        endDate = snapToGrid(days[startDayIdx], Math.max(startY, endY), sc)
      }
      collapseAfterDrag(mu.clientX, mu.clientY)
      if (endDate <= startDate) endDate.setMinutes(endDate.getMinutes() + 15)
      createSpan(startDate, endDate)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
  }

  // ── Touch drag via pointer capture ───────────────────────────────────────
  // pointercancel fires when the browser takes over the gesture for scrolling,
  // giving us a reliable signal to abort without false-firing during normal scrolls.

  // Once the long-press arms a drag, native scrolling must be suppressed by
  // preventDefault-ing touchmove from a non-passive listener. Pointer capture and
  // overflow toggles don't stop the browser's pan gesture, and React registers its
  // touch handlers as passive, so this has to be a native listener.
  useEffect(() => {
    function onTouchMove(e: TouchEvent) {
      if (dragRef.current?.isDrag || eventMoveRef.current?.isDragging || resizeDragActiveRef.current || allDayDragActiveRef.current || swipeRef.current?.direction === 'horizontal' || pinchActiveRef.current || copyGestureRef.current) e.preventDefault()
    }
    document.addEventListener('touchmove', onTouchMove, { passive: false })
    return () => document.removeEventListener('touchmove', onTouchMove)
  }, [])

  // Dismiss touch resize mode when the user taps outside the event or its handles
  useEffect(() => {
    if (!resizingEventId) return
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Element
      if (
        target.closest('[data-resize-handle]') ||
        target.closest(`[data-event-id="${resizingEventId}"]`)
      ) return
      setResizingEventId(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [resizingEventId])

  function stopAutoScroll() {
    if (autoScrollRef.current) {
      cancelAnimationFrame(autoScrollRef.current.rafId)
      autoScrollRef.current = null
    }
  }

  function startAutoScroll(clientX: number, clientY: number) {
    if (autoScrollRef.current) {
      autoScrollRef.current.clientX = clientX
      autoScrollRef.current.clientY = clientY
      return
    }
    const state = { rafId: 0, clientX, clientY }
    autoScrollRef.current = state
    const ZONE = 80
    const MAX_SPEED = 12
    function tick() {
      if (!autoScrollRef.current || autoScrollRef.current !== state) return
      const anyDragActive = dragRef.current?.isDrag || eventMoveRef.current?.isDragging || resizeDragActiveRef.current || allDayDragActiveRef.current
      if (!anyDragActive || !scrollRef.current) { autoScrollRef.current = null; return }
      const rect = scrollRef.current.getBoundingClientRect()
      const distTop = state.clientY - rect.top
      const distBot = rect.bottom - state.clientY
      let speed = 0
      if (distTop < ZONE && distTop >= 0) speed = -MAX_SPEED * (1 - distTop / ZONE)
      else if (distBot < ZONE && distBot >= 0) speed = MAX_SPEED * (1 - distBot / ZONE)
      if (speed !== 0) {
        scrollRef.current.scrollTop += speed
        if (dragRef.current?.isDrag) {
          const endDayIdx = getDayIdxFromX(state.clientX)
          const endY = getYInGrid(state.clientY)
          setDragOverlays(computeOverlays(dragRef.current.startDayIdx, dragRef.current.startY, endDayIdx, endY))
          showHoverLineAt(state.clientX, state.clientY)
        } else if (eventMoveRef.current?.isDragging) {
          const curY = getYInGrid(state.clientY)
          const anchorY = Math.max(0, curY - eventMoveRef.current.offsetPx)
          const curDayIdx = Math.max(0, Math.min(getDayIdxFromX(state.clientX), days.length - 1))
          const isEvDue = isDueOccurrence(eventMoveRef.current.event)
          const autoAnchorY = isEvDue ? curY : anchorY
          const sc = scaleFor(curDayIdx)
          const startSnapped = isEvDue
            ? snapToGridDue(days[curDayIdx], autoAnchorY, sc)
            : dragStartFor(days[curDayIdx], anchorY, sc, eventMoveRef.current.durationMs)
          const startMin = startSnapped.getHours() * 60 + startSnapped.getMinutes()
          const durationMin = eventMoveRef.current.durationMs / 60000
          setMoveOverlay({
            dayIdx: curDayIdx,
            topPx: isEvDue ? duePinTop(sc.toPx(startMin)) : sc.toPx(startMin),
            heightPx: isEvDue ? DUE_PIN_PX : Math.max((durationMin / 60) * sc.hourPx, MIN_EVENT_PX),
          })
        } else if (resizeDragActiveRef.current && resizeStateRef.current) {
          const rs = resizeStateRef.current
          const rsDayIdx = Math.max(0, Math.min(getDayIdxFromX(state.clientX), days.length - 1))
          const snappedMs = snapToGrid(days[rsDayIdx], getYInGrid(state.clientY), scaleFor(rsDayIdx)).getTime()
          if (rs.side === 'top') {
            setResizeOverlay(computeResizeOverlays(Math.min(snappedMs, rs.origEndMs - 15 * 60 * 1000), rs.origEndMs))
          } else {
            setResizeOverlay(computeResizeOverlays(rs.origStartMs, Math.max(snappedMs, rs.origStartMs + 15 * 60 * 1000)))
          }
        } else if (allDayDragActiveRef.current && allDayDragStateRef.current) {
          const { curDayIdx, isDue: isPillDue } = allDayDragStateRef.current
          if (gridRef.current && state.clientY >= gridRef.current.getBoundingClientRect().top) {
            const curY = getYInGrid(state.clientY)
            const sc = scaleFor(curDayIdx)
            const startSnapped = isPillDue
              ? snapToGridDue(days[curDayIdx], curY, sc)
              : dragStartFor(days[curDayIdx], curY, sc, PILL_DROP_MINUTES * 60000)
            const startMin = startSnapped.getHours() * 60 + startSnapped.getMinutes()
            setMoveOverlay({ dayIdx: curDayIdx, topPx: isPillDue ? duePinTop(sc.toPx(startMin)) : sc.toPx(startMin), heightPx: isPillDue ? DUE_PIN_PX : Math.max((PILL_DROP_MINUTES / 60) * sc.hourPx, MIN_EVENT_PX) })
          }
        }
      }
      state.rafId = requestAnimationFrame(tick)
    }
    state.rafId = requestAnimationFrame(tick)
  }

  /**
   * Creates at the grid position pressed, snapped to the quarter hour, for a default half hour.
   * Dragging still sets an exact span; this is the cheap gesture for the common case, and the
   * calendar's main job is now to make adding something easy.
   */
  function openCreateAt(dayIdx: number, y: number) {
    // The same press is dismissing an open popover (both close on a document listener), and a click
    // that closes one thing should not open another.
    if (datePopOpen) return
    const start = snapToGrid(days[dayIdx], y, scaleFor(dayIdx))
    createSpan(start, new Date(start.getTime() + CLICK_CREATE_MINUTES * 60000))
  }

  /** Every grid create lands here: saved straight away with an armed palette activity, else the dialog. */
  function createSpan(start: Date, end: Date) {
    if (armedActivity) createFromPalette(armedActivity, armedTagIds, start, end)
    else openCreate(formatDatetimeLocal(start), formatDatetimeLocal(end))
  }

  function handleGridPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    // Recorded for every pointer type, before the touch-only work below.
    lastPointerTypeRef.current = e.pointerType
    if (e.pointerType !== 'touch') return
    if (pinchActiveRef.current || copyGestureRef.current) return
    const startClientX = e.clientX
    const startClientY = e.clientY
    const startDayIdx = getDayIdxFromX(startClientX)
    const startY = getYInGrid(startClientY)
    const startMin = scaleFor(startDayIdx).toMin(startY)
    const startedOnBlock = !!(e.target as Element).closest('button')
    if (startedOnBlock) {
      // Allow drag creation in the minimum-height overflow zone below the event's true end time.
      // Short events get a visual minimum height (MIN_EVENT_PX) that extends their button below
      // their actual end time; without this check the next 15-min slot appears unreachable.
      const block = (e.target as Element).closest('[data-true-end-px]') as HTMLElement | null
      const trueEndPx = block ? parseFloat(block.dataset.trueEndPx ?? '99999') : 99999
      if (startY < trueEndPx) return
    }
    const pointerId = e.pointerId
    const timer = setTimeout(() => {
      if (!pendingTouchRef.current) return
      pendingTouchRef.current = null
      swipeRef.current = null
      try {
        gridRef.current?.setPointerCapture(pointerId)
      } catch {
        return
      }
      if (scrollRef.current) scrollRef.current.style.overflowY = 'hidden'
      // The long press is the commitment on touch, so the grid opens up here and
      // the press's pixel is re-derived from the minute it landed on.
      expandForDrag(startClientX, startClientY)
      const armedY = scaleFor(startDayIdx).toPx(startMin)
      dragRef.current = { startDayIdx, startClientX, startClientY, startY: armedY, startMin, isDrag: true }
      setDragOverlays(computeOverlays(startDayIdx, armedY, startDayIdx, armedY))
      showHoverLineAt(startClientX, startClientY)
      startAutoScroll(startClientX, startClientY)
      if (navigator.vibrate) navigator.vibrate(30)
    }, 350)
    pendingTouchRef.current = {
      pointerId, startClientX, startClientY, startDayIdx, startY, startMin, timer, startedOnBlock,
      downAt: performance.now(),
      scrollTop: scrollRef.current?.scrollTop ?? 0,
      arrestingScroll: performance.now() - lastScrollAtRef.current < SCROLL_SETTLE_MS,
    }
  }

  function updateHoverLine(e: React.PointerEvent<HTMLDivElement>) {
    const creating = !!dragRef.current?.isDrag
    if (!creating && (e.buttons !== 0 || (e.target as Element).closest('button'))) {
      setHoverLine(null)
      return
    }
    showHoverLineAt(e.clientX, e.clientY)
  }

  function showHoverLineAt(clientX: number, clientY: number) {
    const dayIdx = getDayIdxFromX(clientX)
    const scale = scaleFor(dayIdx)
    const start = snapToGrid(days[dayIdx], getYInGrid(clientY), scale)
    const minutes = Math.round(wallMinute(start.getTime(), sod(days[dayIdx]).getTime()))
    const label = `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
    const topPx = scale.toPx(minutes)
    setHoverLine((prev) => (prev && prev.dayIdx === dayIdx && prev.topPx === topPx ? prev : { dayIdx, topPx, label }))
  }

  function handleGridPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse') {
      updateHoverLine(e)
      return
    }
    if (e.pointerType !== 'touch') return
    if (pendingTouchRef.current && !dragRef.current) {
      const dx = e.clientX - pendingTouchRef.current.startClientX
      const dy = e.clientY - pendingTouchRef.current.startClientY
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (swipeRef.current === null && dist > 5) {
        swipeRef.current = {
          direction: Math.abs(dx) > Math.abs(dy) ? 'horizontal' : 'vertical',
          startX: pendingTouchRef.current.startClientX,
        }
        if (swipeRef.current.direction === 'horizontal') beginSwipe(e.pointerId, swipeRef.current.startX)
      }
      if (dist > 15) {
        clearTimeout(pendingTouchRef.current.timer)
        pendingTouchRef.current = null
      }
      return
    }
    if (!dragRef.current?.isDrag) return
    const endDayIdx = getDayIdxFromX(e.clientX)
    const endY = getYInGrid(e.clientY)
    setDragOverlays(computeOverlays(dragRef.current.startDayIdx, dragRef.current.startY, endDayIdx, endY))
    showHoverLineAt(e.clientX, e.clientY)
    startAutoScroll(e.clientX, e.clientY)
  }

  function commitTouchDrag(clientX: number, clientY: number) {
    stopAutoScroll()
    if (!dragRef.current) return
    const { startDayIdx, startY } = dragRef.current
    dragRef.current = null
    setDragOverlays(new Map())
    setHoverLine(null)
    // Drags can now start on an event's overflow zone; swallow the click the
    // browser fires on the underlying button so the detail modal doesn't open.
    suppressClickRef.current = true
    if (scrollRef.current) scrollRef.current.style.overflowY = ''
    const endDayIdx = getDayIdxFromX(clientX)
    const endY = getYInGrid(clientY)
    let startDate: Date
    let endDate: Date
    if (startDayIdx < endDayIdx) {
      startDate = snapToGrid(days[startDayIdx], startY, scaleFor(startDayIdx))
      endDate = snapToGrid(days[endDayIdx], endY, scaleFor(endDayIdx))
    } else if (startDayIdx > endDayIdx) {
      startDate = snapToGrid(days[endDayIdx], endY, scaleFor(endDayIdx))
      endDate = snapToGrid(days[startDayIdx], startY, scaleFor(startDayIdx))
    } else {
      const sc = scaleFor(startDayIdx)
      startDate = snapToGrid(days[startDayIdx], Math.min(startY, endY), sc)
      endDate = snapToGrid(days[startDayIdx], Math.max(startY, endY), sc)
    }
    collapseAfterDrag(clientX, clientY)
    if (endDate <= startDate) endDate.setMinutes(endDate.getMinutes() + 15)
    createSpan(startDate, endDate)
  }

  function handleGridPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'touch') return
    // A tap: quick, still, and on nothing. Creating an event needs the hold, so the tap is free to ask
    // what the world looks like there instead - but only when it is unambiguously a tap. Everything a
    // scrolling finger does looks like one at some point: it lands to stop momentum, it rests before
    // flicking, it grazes the glass. Each clause below rules out one of those, and a press that fails
    // any of them simply does nothing, which is what it did before this existed.
    const pending = pendingTouchRef.current
    const wasTap =
      !!pending
      && !dragRef.current                                            // the long press never armed a drag
      && !pending.startedOnBlock                                     // an event's overflow zone, not the grid
      && swipeRef.current === null                                   // never moved far enough to latch a direction
      && !pending.arrestingScroll                                    // landed on a view still gliding
      && performance.now() - pending.downAt < TAP_MAX_MS             // a tap, not a parked finger
      && (scrollRef.current?.scrollTop ?? 0) === pending.scrollTop   // the grid held still underneath it
    if (pending) {
      clearTimeout(pending.timer)
      pendingTouchRef.current = null
    }
    if (wasTap) {
      openCreateAt(pending!.startDayIdx, pending!.startY)
      return
    }
    // A horizontal swipe settles itself (beginSwipe).
    if (swipeRef.current?.direction === 'horizontal') {
      swipeRef.current = null
      return
    }
    swipeRef.current = null
    commitTouchDrag(e.clientX, e.clientY)
  }

  function handleGridPointerCancel(e: React.PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'touch') return
    swipeRef.current = null
    stopAutoScroll()
    if (pendingTouchRef.current) {
      clearTimeout(pendingTouchRef.current.timer)
      pendingTouchRef.current = null
    }
    dragRef.current = null
    setDragOverlays(new Map())
    setHoverLine(null)
    collapseAfterDrag(e.clientX, e.clientY)
    if (scrollRef.current) scrollRef.current.style.overflowY = ''
  }

  const allDayEvents = events.filter((e) => e.isAllDay && e.startAt)
  const calendarEvents = events.filter((e) => !e.isAllDay)

  // One scale per visible day. Each column collapses its own empty stretches, so
  // in a multi-day view the hours do not line up across columns - two days with
  // nothing in common have nothing to align on, and forcing a shared scale would
  // mean collapsing only what every day happens to agree is empty.
  const eventsKey = calendarEvents.map((e) => `${e.id}:${e.startAt}:${e.endAt}`).join(',')
  const scales = useMemo(() => {
    if (!compactActive) {
      const linear = linearScale(hourPx)
      return days.map(() => linear)
    }
    return days.map((day) => compactScaleFor(day, calendarEvents, hourPx))
    // eventsKey stands in for calendarEvents, which is a fresh array every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compactActive, hourPx, days, eventsKey])
  scalesRef.current = scales

  const ghostCalendarEvents = useMemo(() => fetchedEvents.filter((e) => !e.isAllDay), [fetchedEvents])
  const ghostAllDayEvents = useMemo(() => fetchedEvents.filter((e) => e.isAllDay && e.startAt), [fetchedEvents])
  const ghostScales = useMemo(() => {
    if (!swipeGhosts) return null
    const scaleOf = (day: Date) => compactActive ? compactScaleFor(day, ghostCalendarEvents, hourPx) : linearScale(hourPx)
    return { prev: prevDays.map(scaleOf), next: nextDays.map(scaleOf) }
  }, [swipeGhosts, compactActive, hourPx, prevDays, nextDays, ghostCalendarEvents])

  const gridHeight = useMemo(() => Math.max(...scales.map((s) => s.totalPx)), [scales])
  gridHeightRef.current = gridHeight

  // Holds the anchored minute at its screen position while the grid's geometry
  // changes. Runs before paint, so no change is seen as a jump.
  //
  // Deliberately NOT one-shot. A single gesture moves the grid in more than one
  // render - the scale switch lands in one, the FLOAT / all-day rows appearing
  // above the grid in another - and which order they arrive in depends on how
  // React batches that particular handler. Re-applying is idempotent (it drives
  // the delta to zero), so the anchor is simply left in place and every render of
  // the cascade converges to the same result, whatever the order.
  //
  // It expires instead: an anchor belongs to the burst of renders it was captured
  // for, and anything later is an unrelated change that must not be yanked to it.
  useLayoutEffect(() => {
    if (!scrollRef.current) return
    // Sized before the scroll below is computed: adding room under the grid does
    // not move the grid, it only lets scrollTop reach far enough to honour the
    // anchor. A viewport's worth is always enough for any minute at any position.
    if (dragSpacerRef.current) {
      dragSpacerRef.current.style.height = dragExpanded ? `${scrollRef.current.clientHeight}px` : '0px'
    }
    const a = anchorRef.current
    if (!a || !gridRef.current) return
    if (performance.now() - a.at > ANCHOR_TTL_MS) {
      anchorRef.current = null
      return
    }
    const sc = scales[Math.min(a.dayIdx, scales.length - 1)]
    if (!sc) return
    const delta = gridRef.current.getBoundingClientRect().top + sc.toPx(a.min) - a.viewportY
    if (Math.abs(delta) < 0.5) return
    const top = Math.max(0, scrollRef.current.scrollTop + delta)
    scrollRef.current.scrollTop = top
    // The browser clamps to the real maximum; mirror what actually took effect
    // rather than what was asked for, or the Due row's fold test goes wrong.
    setScrollTop(scrollRef.current.scrollTop)
  }, [scales, isDraggingGridEvent, isDraggingPill, dragExpanded])
  const dayAllDayEvents = useMemo(() => {
    const ds = sod(days[0]).getTime()
    const de = eodMs(ds)
    return allDayEvents.filter((e) => {
      const startMs = new Date(e.startAt!).getTime()
      const endMs = effectiveAllDayEnd(e)
      return startMs < de && endMs > ds
    })
  }, [allDayEvents, days])

  const allDayLayout = useMemo(() => {
    if (view === 'day') return []
    const sorted = [...allDayEvents].sort((a, b) =>
      new Date(a.startAt!).getTime() - new Date(b.startAt!).getTime()
    )
    return assignAllDayRows(sorted, days)
  }, [allDayEvents, days, view])

  // A move is in flight: the FLOAT / all-day rows are revealed as drop targets, and
  // the Due and Soon rows are taken away. They list occurrences from outside the
  // visible range and neither accepts a drop, so while dragging they are only height
  // between the pointer and the grid - close enough to the top edge to trip autoscroll
  // over rows that can't accept the thing being dragged.
  const trayDragActive = isDraggingGridEvent || isDraggingPill

  // The tray carries its own closing edge and the gap below it, so it may only be
  // rendered when one of its rows is - otherwise it draws a stray band and a
  // double line under the day headers.
  const showTray =
    (overduePastItems.length > 0 && !trayDragActive) ||
    (upcomingDueItems.length > 0 && !trayDragActive) ||
    floatingTasks.length > 0 ||
    (view === 'day' ? dayAllDayEvents.length > 0 : allDayEvents.length > 0) ||
    trayDragActive

  function duePinsFor(dayList: Date[], scaleList: TimeScale[], evs: Occurrence[]): Occurrence[] {
    const allDue = evs.filter((e) => isDueOccurrence(e) && e.status === 'pending')
    // EOD pins (23:xx) are always shown in the sticky row
    const eod = allDue.filter(isEODDue)
    // Non-EOD pins only appear in the sticky row when scrolled below the fold
    const scrollRefTop = scrollRef.current?.getBoundingClientRect().top ?? 0
    const gridTop = timeGridRef.current?.getBoundingClientRect().top ?? scrollRefTop
    const gridOffset = gridTop - scrollRefTop + scrollTop
    const visibleBottom = scrollTop + (scrollRef.current?.clientHeight ?? 600)
    const belowFold = allDue.filter((e) => {
      if (isEODDue(e)) return false
      const d = new Date(e.startAt!)
      const di = dayList.findIndex((day) => isSameDay(day, d))
      const sc = scaleList[di < 0 ? 0 : di]
      const pinScrollPos = gridOffset + sc.toPx(d.getHours() * 60 + d.getMinutes())
      return pinScrollPos > visibleBottom
    })
    return [...eod, ...belowFold].sort((a, b) => new Date(a.startAt!).getTime() - new Date(b.startAt!).getTime())
  }
  const duePinsForRow = useMemo(
    () => duePinsFor(days, scales, calendarEvents),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [eventsKey, scrollTop, hourPx, days, scales, trayHeight],
  )

  // ── Day-cell renderers, shared by the live view and the swipe ghosts ──────

  function renderHeaderCells(dayList: Date[]) {
    return dayList.map((day) => (
      <div
        key={day.toISOString()}
        className={`flex-1 border-r py-2 text-center text-xs ${
          isSameDay(day, effectiveToday) ? 'font-semibold text-primary' : 'text-muted-foreground'
        }`}
        style={{ borderColor: 'var(--calendar-line)' }}
      >
        {dayHeader(day)}
      </div>
    ))
  }

  function renderAllDayBackground(dayList: Date[], highlight: boolean) {
    return (
      <div className="pointer-events-none absolute inset-0 flex">
        {dayList.map((day, idx) => (
          <div
            key={day.toISOString()}
            className={`flex-1 border-r transition-colors ${highlight && dragDropTarget === 'allday' && dragDropDayIdx === idx ? 'bg-primary/10' : ''}`}
            style={{ borderColor: 'var(--calendar-line)' }}
          />
        ))}
      </div>
    )
  }

  function renderGhostAllDay(dayList: Date[]) {
    const ds = dayList[0].getTime()
    const de = addDays(dayList[dayList.length - 1], 1).getTime()
    const evs = ghostAllDayEvents
      .filter((e) => new Date(e.startAt!).getTime() < de && effectiveAllDayEnd(e) > ds)
      .sort((a, b) => new Date(a.startAt!).getTime() - new Date(b.startAt!).getTime())
    const n = dayList.length
    return (
      <div className="relative flex-1">
        {renderAllDayBackground(dayList, false)}
        {assignAllDayRows(evs, dayList).map(({ id, row, startIdx, endIdx }) => {
          const e = evs.find((ev) => ev.id === id)!
          const colors = eventAllDayColors(e, colorBy)
          return (
            <div
              key={id}
              style={{
                position: 'absolute',
                left: `calc(${(startIdx / n) * 100}% + 2px)`,
                width: `calc(${((endIdx - startIdx) / n) * 100}% - 4px)`,
                top: row * 24 + 2,
                height: 20,
                ...colors.style,
              }}
              className={`truncate rounded-[3px] px-1.5 text-left text-[11px] font-medium leading-tight ${e.status === 'done' ? 'opacity-50 line-through' : ''} ${colors.className}`}
            >
              {calendarTitle(e)}
            </div>
          )
        })}
      </div>
    )
  }

  function renderGhostDayAllDay(day: Date) {
    const ds = sod(day).getTime()
    const de = eodMs(ds)
    const evs = ghostAllDayEvents.filter((e) => new Date(e.startAt!).getTime() < de && effectiveAllDayEnd(e) > ds)
    return (
      <div className="flex flex-1 flex-col gap-0.5 border-r px-0.5 py-0.5" style={{ borderColor: 'var(--calendar-line)' }}>
        {evs.map((e) => {
          const colors = eventAllDayColors(e, colorBy)
          return (
            <div key={e.id} className={`w-full truncate rounded-[3px] px-1.5 py-0.5 text-left text-[11px] font-medium leading-tight ${e.status === 'done' ? 'opacity-50 line-through' : ''} ${colors.className}`} style={colors.style}>
              {calendarTitle(e)}
            </div>
          )
        })}
      </div>
    )
  }

  function renderGhostColumns(dayList: Date[], scaleList: TimeScale[]) {
    return dayList.map((day, idx) => (
      <DayColumn
        key={day.toISOString()}
        day={day}
        allEvents={ghostCalendarEvents}
        onEventClick={noop}
        hoverLine={null}
        overlay={null}
        moveOverlay={null}
        resizeOverlay={null}
        isToday={isSameDay(day, new Date())}
        borderLeft={false}
        borderRight={true}
        onEventMoveStart={noop}
        onEventResizeStart={noop}
        suppressClickRef={suppressClickRef}
        movingEventId={null}
        resizingEventId={null}
        scale={scaleList[idx]}
        gridHeight={gridHeight}
        navCount={0}
      />
    ))
  }

  function renderDueCells(dayList: Date[], pins: Occurrence[], interactive: boolean) {
    const stages = stagesByDay(dayList)
    return dayList.map((day, dayIdx) => {
      const ds = sod(day).getTime()
      const dayPins = pins.filter((o) => {
        const t = new Date(o.startAt!).getTime()
        return t >= ds && t < eodMs(ds)
      })
      return (
        <div key={day.toISOString()} className="flex min-w-0 flex-1 flex-col gap-0.5 overflow-hidden border-r px-0.5 py-0.5" style={{ borderColor: 'var(--calendar-line)' }}>
          {dayPins.map((o) => {
            const pinColor = occurrenceColor(o, colorBy)
            const accentColor = pinColor ?? 'var(--color-primary)'
            const leftColor = pinColor ?? 'var(--color-border)'
            const isHex = accentColor.startsWith('#')
            const bgColor = isHex ? `${accentColor}18` : `color-mix(in srgb, ${accentColor} 9%, transparent)`
            const time = timeLabel(o.startAt!)
            return (
              <button
                key={o.id}
                tabIndex={interactive ? undefined : -1}
                onPointerDown={interactive ? (ev) => handleAllDayPillMoveStart(ev, o, rescheduleEvent) : undefined}
                onClick={interactive ? () => { if (!suppressClickRef.current) openDetail(o) } : undefined}
                className={`flex w-full items-center overflow-hidden rounded-[3px] text-left text-[10px] font-medium leading-tight transition-all duration-150 hover:opacity-80 cursor-grab active:cursor-grabbing select-none ${movingEventId === o.id ? 'opacity-20' : pendingAllDayDragId === o.id ? 'opacity-50 scale-95' : ''}`}
                style={{ border: o.isPlanned ? `1.5px dashed ${accentColor}` : `1px solid ${accentColor}`, backgroundColor: bgColor, touchAction: 'none' }}
              >
                <div style={{ width: 3, minWidth: 3, alignSelf: 'stretch', background: leftColor }} className="shrink-0" />
                <div className="flex min-w-0 flex-1 items-center gap-1 px-1.5 py-0.5">
                  <p className="min-w-0 flex-1 truncate" style={{ color: accentColor }}>{calendarTitle(o)}</p>
                  <span className="shrink-0 text-[9px] leading-none opacity-60" style={{ color: accentColor }}>{time}</span>
                </div>
              </button>
            )
          })}
          {stages[dayIdx].map(({ occurrence, subtask }) => {
            const color = occurrenceColor(occurrence, colorBy) ?? 'var(--color-primary)'
            return (
              <button
                key={subtask.id}
                tabIndex={interactive ? undefined : -1}
                onClick={interactive ? () => openDetail(occurrence) : undefined}
                title={`${subtask.title} · ${occurrence.effectiveTitle}`}
                className="flex w-full items-center gap-1 overflow-hidden rounded-[3px] border border-dashed px-1.5 py-0.5 text-left text-[10px] font-medium leading-tight transition-opacity hover:opacity-80"
                style={{ borderColor: color, color }}
              >
                <CalendarClock className="h-2.5 w-2.5 shrink-0" strokeWidth={2.5} />
                <span className="min-w-0 flex-1 truncate">{subtask.title}</span>
              </button>
            )
          })}
        </div>
      )
    })
  }

  const lineColor = { borderColor: 'var(--calendar-line)' }

  return (
    <div className="flex flex-1 overflow-hidden">
      <div className="flex flex-1 flex-col overflow-hidden min-w-0">
      {/* Header */}
      <CalendarHeader
        view={view}
        days={days}
        current={current}
        minDate={hidePast ? formatDateInput(effectiveToday) : undefined}
        atStart={atStart}
        compact={compact}
        datePopOpen={datePopOpen}
        onDatePopOpenChange={setDatePopOpen}
        datePopRef={datePopRef}
        onPrev={prev}
        onNext={next}
        onPrevDay={prevDay}
        onNextDay={nextDay}
        onToday={goToday}
        onPickDate={(d) => setCurrent(view === 'week' ? weekStart(d) : d)}
        onToggleCompact={toggleCompact}
        onChangeView={changeView}
        onCycleView={cycleView}
        onCreate={() => openCreate()}
        paletteOpen={paletteOpen}
        filterCount={activeFilterCount(filters) + (filters.search.trim() ? 1 : 0)}
        onOpenFilter={() => setFilterOpen(true)}
        onTogglePalette={() => {
          setPaletteOpen((o) => {
            localStorage.setItem('loom-calendar-palette', o ? '0' : '1')
            return !o
          })
          setArmed(null)
        }}
      />

      {paletteOpen && view !== 'month' && paletteActivities.length > 0 && (
        <ActivityPalette activities={paletteActivities} armedId={armedActivity?.id ?? null} armedTagIds={armedTagIds} onTap={tapPaletteChip} />
      )}

      {view === 'month' ? (
        monthLoading ? (
          <div className="flex flex-1 items-center justify-center">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : (
          <MonthGrid
            panels={[
              { cells: prevMonthCells, month: addMonths(current, -1).getMonth(), events: prevMonthEvents },
              { cells: monthCells, month: current.getMonth(), events: monthEvents },
              { cells: nextMonthCells, month: addMonths(current, 1).getMonth(), events: nextMonthEvents },
            ]}
            today={effectiveToday}
            colorBy={colorBy}
            hidePast={hidePast}
            atStart={atStart}
            onOpenDay={setMonthDay}
            onStep={(step) => { fireNav(step > 0 ? 'forward' : 'back'); setCurrent((d) => addMonths(d, step)) }}
          />
        )
      ) : isLoading ? (
        <div className="flex flex-1 items-center justify-center">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      ) : (
        <div ref={scrollRef} className="scroll-slim flex-1 overflow-y-auto overflow-x-hidden flex flex-col" style={{ WebkitTouchCallout: 'none' }} onScroll={(e) => { lastScrollAtRef.current = performance.now(); setScrollTop(e.currentTarget.scrollTop) }}>
          {/* Multi-day headers + all-day row — sticky, inside scroll container to share column widths */}
          {view !== 'day' && (
            <div className="sticky top-0 z-40 bg-background">
              {/* This border-b doubles as the grid's 00:00 line, which is why the line
                  loop skips m=0 - so it carries the same weight as the rest of them. */}
              <div className="flex border-b" style={lineColor}>
                <div className="w-12 shrink-0" />
                <SwipeTrack
                  register={registerSwipeTrack}
                  className="border-l"
                  style={lineColor}
                  prev={swipeGhosts ? renderHeaderCells(prevDays) : null}
                  next={swipeGhosts ? renderHeaderCells(nextDays) : null}
                >
                  {renderHeaderCells(days)}
                </SwipeTrack>
              </div>
              {showTray && (
                <CalendarTray
                  trayDragActive={trayDragActive}
                  overduePastItems={overduePastItems}
                  upcomingDueItems={upcomingDueItems}
                  floatingTasks={floatingTasks}
                  floatRowRef={floatRowRef}
                  floatHighlighted={dragDropTarget === 'float'}
                  movingEventId={movingEventId}
                  pendingDragId={pendingAllDayDragId}
                  onTaskClick={(o) => { if (!suppressClickRef.current) openDetail(o) }}
                  onRescheduleDragStart={(info, o) => handleAllDayPillMoveStart(info, o, rescheduleEvent)}
                  onFloatDragStart={(info, o) => handleAllDayPillMoveStart(info, o, o.startAt ? rescheduleEvent : scheduleFloating)}
                  onHeightChange={setTrayHeight}
                >
                {(allDayEvents.length > 0 || isDraggingGridEvent || isDraggingPill) && (
                  <div ref={allDayRowRef} className="flex">
                    <div className="flex w-12 shrink-0 items-center justify-end pr-2 py-0.5">
                      <span className="text-[9px] font-medium uppercase tracking-wide text-muted-foreground">Today</span>
                    </div>
                    <SwipeTrack
                      register={registerSwipeTrack}
                      className="border-l"
                      style={{ ...lineColor, height: Math.max(26, (allDayLayout.reduce((m, r) => Math.max(m, r.row), -1) + 1) * 24 + 4) }}
                      prev={swipeGhosts ? renderGhostAllDay(prevDays) : null}
                      next={swipeGhosts ? renderGhostAllDay(nextDays) : null}
                    >
                    <div className="relative flex-1">
                      {renderAllDayBackground(days, true)}
                      {allDayLayout.map(({ id, row, startIdx, endIdx }) => {
                        const e = allDayEvents.find((ev) => ev.id === id)!
                        const n = days.length
                        return (
                          <button
                            key={e.id}
                            onPointerDown={(ev) => handleAllDayPillMoveStart(ev, e)}
                            onClick={() => { if (!suppressClickRef.current) openDetail(e) }}
                            style={{
                              position: 'absolute',
                              left: `calc(${(startIdx / n) * 100}% + 2px)`,
                              width: `calc(${((endIdx - startIdx) / n) * 100}% - 4px)`,
                              top: row * 24 + 2,
                              height: 20,
                              touchAction: 'none',
                              ...eventAllDayColors(e, colorBy).style,
                            }}
                            className={`truncate rounded-[3px] px-1.5 text-left text-[11px] font-medium leading-tight transition-all duration-150 hover:opacity-80 cursor-grab active:cursor-grabbing select-none ${e.status === 'done' ? 'opacity-50 line-through' : movingEventId === e.id ? 'opacity-20' : pendingAllDayDragId === e.id ? 'opacity-50 scale-95' : ''} ${eventAllDayColors(e, colorBy).className}`}
                          >
                            {calendarTitle(e)}
                          </button>
                        )
                      })}
                    </div>
                    </SwipeTrack>
                  </div>
                )}
                </CalendarTray>
              )}
            </div>
          )}

          {/* Day view all-day row */}
          {view === 'day' && showTray && (
            <div className="sticky top-0 z-40 bg-background">
              <CalendarTray
                trayDragActive={trayDragActive}
                overduePastItems={overduePastItems}
                upcomingDueItems={upcomingDueItems}
                floatingTasks={floatingTasks}
                floatRowRef={floatRowRef}
                floatHighlighted={dragDropTarget === 'float'}
                movingEventId={movingEventId}
                pendingDragId={pendingAllDayDragId}
                onTaskClick={(o) => { if (!suppressClickRef.current) openDetail(o) }}
                onRescheduleDragStart={(info, o) => handleAllDayPillMoveStart(info, o, rescheduleEvent)}
                onFloatDragStart={(info, o) => handleAllDayPillMoveStart(info, o, o.startAt ? rescheduleEvent : scheduleFloating)}
                onHeightChange={setTrayHeight}
              >
                {(dayAllDayEvents.length > 0 || isDraggingGridEvent) && (
                  <div ref={allDayRowRef} className={`flex transition-colors ${dragDropTarget === 'allday' ? 'bg-primary/10' : ''}`}>
                    <div className="w-12 shrink-0 flex items-center justify-end pr-2">
                      <span className="text-[9px] font-medium uppercase tracking-wide text-muted-foreground">Today</span>
                    </div>
                    <SwipeTrack
                      register={registerSwipeTrack}
                      className="border-l"
                      style={lineColor}
                      prev={swipeGhosts ? renderGhostDayAllDay(prevDays[0]) : null}
                      next={swipeGhosts ? renderGhostDayAllDay(nextDays[0]) : null}
                    >
                    <div className="flex flex-1 flex-col gap-0.5 border-r px-0.5 py-0.5 min-h-[26px]" style={lineColor}>
                      {dayAllDayEvents.map((e) => (
                        <button key={e.id} onPointerDown={(ev) => handleAllDayPillMoveStart(ev, e)} onClick={() => { if (!suppressClickRef.current) openDetail(e) }} className={`w-full truncate rounded-[3px] px-1.5 py-0.5 text-left text-[11px] font-medium leading-tight transition-all duration-150 hover:opacity-80 cursor-grab active:cursor-grabbing select-none ${e.status === 'done' ? 'opacity-50 line-through' : movingEventId === e.id ? 'opacity-20' : pendingAllDayDragId === e.id ? 'opacity-50 scale-95' : ''} ${eventAllDayColors(e, colorBy).className}`} style={{ touchAction: 'none', ...eventAllDayColors(e, colorBy).style }}>
                          {calendarTitle(e)}
                        </button>
                      ))}
                    </div>
                    </SwipeTrack>
                  </div>
                )}
              </CalendarTray>
            </div>
          )}

          <div ref={timeGridRef} className="flex flex-1" style={{ minHeight: gridHeight }}>
            {/* Hour labels. One shared gutter can only speak for one scale: with a
                single column that is always true, and expanded every column shares
                the linear scale, so it labels those. Only compact multi-day - where
                each column drops its own empty stretches independently - leaves it
                blank. */}
            <div className="relative w-12 shrink-0">
              {!(compactActive && days.length > 1) && gutterLabels(scales[0]).map(({ min, px }) => (
                <div
                  key={min}
                  className="absolute right-2 select-none text-[10px] leading-none text-muted-foreground"
                  style={{ top: Math.max(0, px - 6) }}
                >
                  {minuteLabel(min)}
                </div>
              ))}
            </div>

            {/* Day columns */}
            <SwipeTrack
              register={registerSwipeTrack}
              className="border-l"
              style={lineColor}
              prev={ghostScales ? renderGhostColumns(prevDays, ghostScales.prev) : null}
              next={ghostScales ? renderGhostColumns(nextDays, ghostScales.next) : null}
            >
            <div
              ref={gridRef}
              className="flex flex-1 min-w-0 cursor-crosshair select-none"
              onMouseDown={handleGridMouseDown}
              onPointerDown={handleGridPointerDown}
              onPointerMove={handleGridPointerMove}
              onPointerLeave={() => setHoverLine(null)}
              onPointerUp={handleGridPointerUp}
              onPointerCancel={handleGridPointerCancel}
            >
              {days.map((day, idx) => (
                <DayColumn
                  key={day.toISOString()}
                  day={day}
                  allEvents={calendarEvents}
                  onEventClick={openDetail}
                  hoverLine={hoverLine?.dayIdx === idx ? hoverLine : null}
                  overlay={dragOverlays.get(idx) ?? null}
                  overlayColor={armedActivity ? activityColor(armedActivity, colorBy) ?? 'var(--muted-foreground)' : null}
                  moveOverlay={moveOverlay?.dayIdx === idx ? { topPx: moveOverlay.topPx, heightPx: moveOverlay.heightPx } : null}
                  resizeOverlay={resizeOverlay.get(idx) ?? null}
                  isToday={isSameDay(day, new Date())}
                  borderLeft={false}
                  borderRight={true}
                  onEventMoveStart={handleEventMoveStart}
                  onEventResizeStart={handleResizeStart}
                  suppressClickRef={suppressClickRef}
                  movingEventId={movingEventId}
                  resizingEventId={resizingEventId}
                  scale={scales[idx]}
                  gridHeight={gridHeight}
                  animateDir={navDir}
                  navCount={navCount}
                />
              ))}
            </div>
            </SwipeTrack>
          </div>
          {/* Scroll room for the anchor, only while a drag has the grid expanded.
              Holding a minute at a fixed screen position needs the scroll range to
              reach - and when the compact grid was shorter than the viewport there
              is none to start with, so the browser silently clamps and the whole
              grid lurches by the shortfall. Sized in the anchor's layout effect,
              the only place that knows the viewport height. Ahead of the Due row so
              that stays the last thing in the scroll content. */}
          <div ref={dragSpacerRef} aria-hidden className="shrink-0" style={{ height: 0 }} />
          {(duePinsForRow.length > 0 || stagesByDay(days).some((s) => s.length > 0)) && (
            <div className="sticky bottom-0 z-40 flex border-t bg-background" style={{ borderTopColor: 'var(--calendar-edge)' }}>
              <div className="w-12 shrink-0 flex items-center justify-end pr-2 py-1">
                <span className="text-[9px] font-medium uppercase tracking-wide text-muted-foreground">Due</span>
              </div>
              <SwipeTrack
                register={registerSwipeTrack}
                className="border-l"
                style={lineColor}
                prev={ghostScales ? renderDueCells(prevDays, duePinsFor(prevDays, ghostScales.prev, ghostCalendarEvents), false) : null}
                next={ghostScales ? renderDueCells(nextDays, duePinsFor(nextDays, ghostScales.next, ghostCalendarEvents), false) : null}
              >
                {renderDueCells(days, duePinsForRow, true)}
              </SwipeTrack>
            </div>
          )}
        </div>
      )}

      </div>

      <MonthDayModal
        day={view === 'month' ? monthDay : null}
        events={monthEvents}
        hidePast={hidePast}
        onClose={() => setMonthDay(null)}
        onCreate={(d) => openCreate(formatDatetimeLocal(d))}
        onEdit={openEdit}
        onSchedule={openSchedule}
        onDuplicate={openDuplicate}
        onEditActivity={openEditActivity}
        onAddFollowUp={openFollowUp}
      />

      <CalendarFilterModal
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        filters={filters}
        onChange={setFilters}
      />

      <EventDetailModal
        open={modals.detail.open}
        onClose={modals.detail.close}
        event={modals.detail.event}
        onEdit={(o) => { modals.detail.close(); openEdit(o) }}
        onSchedule={(o) => { modals.detail.close(); openSchedule(o) }}
        onDuplicate={openDuplicate}
        onEditActivity={openEditActivity}
        onAddFollowUp={openFollowUp}
      />

      <MoveOrSkipModal
        open={pendingMove !== null}
        onClose={() => setPendingMove(null)}
        move={pendingMove}
      />

      <ActivityModal
        key={modals.activityModal.activity?.id ?? 'none'}
        open={modals.activityModal.open}
        onClose={modals.activityModal.close}
        activity={modals.activityModal.activity}
        goals={goals}
        categories={categories}
        tags={tags}
      />

      <EventModal
        key={`${modals.eventModal.openCount}-${modals.eventModal.occurrence?.id ?? modals.eventModal.duplicateFrom?.id ?? modals.eventModal.followUpOf?.id ?? modals.eventModal.defaultStartAt ?? 'new'}-${modals.eventModal.scheduleOnly}-${modals.eventModal.occurrence?.startAt ?? ''}`}
        open={modals.eventModal.open}
        onClose={modals.eventModal.close}
        occurrence={modals.eventModal.occurrence}
        duplicateFrom={modals.eventModal.duplicateFrom}
        focusStartAt={modals.eventModal.focusStartAt}
        defaultStartAt={modals.eventModal.defaultStartAt}
        defaultEndAt={modals.eventModal.defaultEndAt}
        scheduleOnly={modals.eventModal.scheduleOnly}
        followUpOf={modals.eventModal.followUpOf}
      />
    </div>
  )
}
