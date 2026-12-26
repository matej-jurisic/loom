import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { OccurrenceListRow } from '@/components/events/OccurrenceListRow'
import { eodMs, inDateRange, isSameDay, timeLabel } from '@/lib/calendarDates'
import { eventAllDayColors, calendarTitle } from '@/lib/calendarLayout'
import { weekdayDate } from '@/lib/dates'
import { SWIPE_SLOP_PX, monthSwipeStep, releaseVelocity } from '@/lib/calendarSwipe'
import type { SwipeSample } from '@/lib/calendarSwipe'
import type { Activity, CalendarColorBy, Occurrence, OccurrenceRef } from '@/lib/types'

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
// Chips a cell shows from sm up before folding the rest into "+N"; below sm it is however many fit.
const MAX_CHIPS = 3
const MIN_CELL_PX = 72
// Below sm: a row plus its gap, and what a cell spends on padding, border and the date.
const ROW_PX = 15
const CELL_CHROME_PX = 26
const SLIDE_MS = 180

/** All-day first, then by start; what a day cell and its dialog list, in order. */
export function occurrencesOnDay(events: Occurrence[], day: Date): Occurrence[] {
  const ds = day.getTime()
  const de = eodMs(ds)
  return events
    .filter((o) => inDateRange(o, ds, de))
    .sort((a, b) => {
      if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1
      return new Date(a.startAt!).getTime() - new Date(b.startAt!).getTime()
    })
}

function dayTimeText(o: Occurrence, day: Date): string | null {
  if (o.isAllDay || !o.startAt) return null
  const ds = day.getTime()
  const de = eodMs(ds)
  const s = new Date(o.startAt).getTime()
  const from = s >= ds ? timeLabel(o.startAt) : '00:00'
  if (!o.endAt) return from
  const e = new Date(o.endAt).getTime()
  return `${from} - ${e <= de ? timeLabel(o.endAt) : '24:00'}`
}

export interface MonthPanelData {
  cells: Date[]
  /** The month the panel is for, 0-11; cells outside it are shaded. */
  month: number
  events: Occurrence[]
}

interface MonthGridProps {
  /** Previous, current and next month. The outer two sit off-screen and slide in on a swipe. */
  panels: [MonthPanelData, MonthPanelData, MonthPanelData]
  today: Date
  colorBy: CalendarColorBy
  /** Leaves the squares before today empty. */
  hidePast: boolean
  /** No paging back from here. */
  atStart: boolean
  onOpenDay: (day: Date) => void
  /** Pages the month: -1 back, 1 forward. */
  onStep: (step: number) => void
}

export function MonthGrid({ panels, today, colorBy, hidePast, atStart, onOpenDay, onStep }: MonthGridProps) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const swipeRef = useRef<{ id: number; x: number; y: number; dir: 'h' | 'v' | null; offset: number; samples: SwipeSample[] } | null>(null)
  // A swipe lifting over a square must not also open it.
  const suppressClickRef = useRef(false)
  const animatingRef = useRef(false)

  /** Offsets the track from rest, where the middle (current) month fills the viewport. */
  function setX(px: number, animate: boolean) {
    const el = trackRef.current
    if (!el) return
    el.style.transition = animate ? `transform ${SLIDE_MS}ms ease-out` : 'none'
    el.style.transform = `translateX(calc(-100% / 3 + ${px}px))`
  }

  function onPointerDown(e: React.PointerEvent) {
    suppressClickRef.current = false
    if (e.pointerType !== 'touch' || animatingRef.current || swipeRef.current) return
    swipeRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dir: null, offset: 0, samples: [] }
  }

  function onPointerMove(e: React.PointerEvent) {
    const s = swipeRef.current
    if (!s || s.id !== e.pointerId || s.dir === 'v') return
    const dx = e.clientX - s.x
    const dy = e.clientY - s.y
    if (s.dir === null) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) <= SWIPE_SLOP_PX) return
      s.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
      if (s.dir === 'v') return
    }
    const width = viewportRef.current?.clientWidth ?? 0
    s.offset = Math.max(-width, Math.min(atStart ? 0 : width, dx - Math.sign(dx) * SWIPE_SLOP_PX))
    s.samples.push({ t: e.timeStamp, x: e.clientX })
    while (s.samples.length > 2 && e.timeStamp - s.samples[0].t > 200) s.samples.shift()
    setX(s.offset, false)
  }

  function onPointerEnd(e: React.PointerEvent, cancelled: boolean) {
    const s = swipeRef.current
    if (!s || s.id !== e.pointerId) return
    swipeRef.current = null
    if (s.dir !== 'h') return
    suppressClickRef.current = true
    s.samples.push({ t: e.timeStamp, x: e.clientX })
    const width = viewportRef.current?.clientWidth ?? 0
    const step = cancelled ? 0 : monthSwipeStep(s.offset, releaseVelocity(s.samples), width)
    if (step === 0) { setX(0, true); return }
    // Ease the neighbour fully into view, then commit: the new current month is what that
    // panel already showed, so dropping the offset in the same frame is seamless.
    animatingRef.current = true
    setX(-step * width, true)
    setTimeout(() => {
      flushSync(() => onStep(step))
      setX(0, false)
      animatingRef.current = false
    }, SLIDE_MS)
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="grid grid-cols-7 border-b" style={LINE}>
        {WEEKDAY_HEADERS.map((w) => (
          <div key={w} className="py-2 text-center text-xs text-muted-foreground">{w}</div>
        ))}
      </div>
      <div
        ref={viewportRef}
        className="relative flex-1 overflow-hidden"
        style={{ touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => onPointerEnd(e, false)}
        onPointerCancel={(e) => onPointerEnd(e, true)}
      >
        <div ref={trackRef} className="flex h-full w-[300%]" style={{ transform: 'translateX(calc(-100% / 3))' }}>
          {/* Keyed by month, not slot: after a swipe the neighbour's own DOM becomes the current
              panel untouched, instead of the old panel re-rendering (and its shared edge week
              fading through the in-month/out-of-month colour change). */}
          {panels.map((p, i) => (
            <MonthPanel
              key={`${p.cells[p.cells.length - 7].getFullYear()}-${p.month}`}
              data={p}
              today={today}
              colorBy={colorBy}
              hidePast={hidePast}
              current={i === 1}
              onOpenDay={(day) => { if (!suppressClickRef.current) onOpenDay(day) }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

const LINE = { borderColor: 'var(--calendar-line)' }

function MonthPanel({ data, today, colorBy, hidePast, current, onOpenDay }: {
  data: MonthPanelData
  today: Date
  colorBy: CalendarColorBy
  hidePast: boolean
  current: boolean
  onOpenDay: (day: Date) => void
}) {
  const { cells, month, events } = data
  const byDay = useMemo(() => cells.map((d) => occurrencesOnDay(events, d)), [cells, events])
  const weeks = cells.length / 7

  const gridRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)
  useLayoutEffect(() => {
    const el = gridRef.current!
    const measure = () => setHeight(el.clientHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const fit = Math.floor((Math.max(MIN_CELL_PX, height / weeks) - CELL_CHROME_PX) / ROW_PX)

  return (
    <div
      ref={gridRef}
      aria-hidden={!current}
      inert={!current}
      className="grid h-full w-1/3 shrink-0 grid-cols-7 overflow-y-auto"
      style={{ gridTemplateRows: `repeat(${weeks}, minmax(${MIN_CELL_PX}px, 1fr))`, touchAction: 'pan-y' }}
    >
        {cells.map((day, i) => {
          const items = byDay[i]
          const inMonth = day.getMonth() === month
          const isToday = isSameDay(day, today)
          if (hidePast && day < today)
            return <div key={day.toISOString()} className={`border-b border-r ${i % 7 === 6 ? 'border-r-0' : ''}`} style={LINE} />
          // The "+N" line takes the place of a row.
          const rows = items.length > fit ? fit - 1 : items.length
          return (
            <button
              key={day.toISOString()}
              type="button"
              onClick={() => onOpenDay(day)}
              aria-label={`${weekdayDate(day, true)}, ${items.length} ${items.length === 1 ? 'item' : 'items'}`}
              className={`flex min-w-0 flex-col items-stretch gap-0.5 overflow-hidden border-b border-r p-0.5 text-left sm:p-1 transition-colors hover:bg-muted/60 ${
                i % 7 === 6 ? 'border-r-0' : ''
              } ${inMonth ? '' : 'bg-muted/30'}`}
              style={LINE}
            >
              <span
                className={`flex h-5 min-w-5 items-center justify-center self-start rounded-full px-1 text-xs ${
                  isToday
                    ? 'bg-primary font-semibold text-primary-foreground'
                    : inMonth ? 'text-foreground' : 'text-muted-foreground/60'
                }`}
              >
                {day.getDate()}
              </span>

              {/* sm and up: titled chips */}
              <div className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                {items.slice(0, MAX_CHIPS).map((o) => {
                  const { className, style } = eventAllDayColors(o, colorBy)
                  const time = o.isAllDay || !o.startAt ? null : timeLabel(o.startAt)
                  return (
                    <span
                      key={o.id}
                      className={`truncate rounded px-1 py-px text-[11px] leading-4 ${className} ${
                        o.status === 'done' ? 'line-through opacity-50' : ''
                      } ${inMonth ? '' : 'opacity-60'}`}
                      style={style}
                    >
                      {time && <span className="mr-1 tabular-nums text-muted-foreground">{time}</span>}
                      {calendarTitle(o)}
                    </span>
                  )
                })}
                {items.length > MAX_CHIPS && (
                  <span className="px-1 text-[11px] leading-4 text-muted-foreground">+{items.length - MAX_CHIPS}</span>
                )}
              </div>

              {/* below sm: a title row per item, cut off without an ellipsis to fit more of it */}
              <div className="flex min-w-0 flex-col gap-px sm:hidden">
                {items.slice(0, rows).map((o) => {
                  const { className, style } = eventAllDayColors(o, colorBy)
                  return (
                    <span
                      key={o.id}
                      className={`overflow-hidden whitespace-nowrap rounded-sm px-0.5 text-[10px] leading-[14px] ${className} ${
                        o.status === 'done' ? 'line-through opacity-50' : ''
                      } ${inMonth ? '' : 'opacity-60'}`}
                      style={style}
                    >
                      {calendarTitle(o)}
                    </span>
                  )
                })}
                {items.length > rows && (
                  <span className="px-0.5 text-[10px] leading-[14px] text-muted-foreground">+{items.length - rows}</span>
                )}
              </div>
            </button>
          )
        })}
    </div>
  )
}

interface MonthDayModalProps {
  day: Date | null
  events: Occurrence[]
  hidePast: boolean
  onClose: () => void
  onCreate: (day: Date) => void
  onEdit: (o: Occurrence) => void
  onSchedule: (o: Occurrence) => void
  onDuplicate: (o: Occurrence) => void
  onEditActivity: (a: Activity) => void
  onAddFollowUp: (source: OccurrenceRef) => void
}

export function MonthDayModal({ day, events, hidePast, onClose, onCreate, onEdit, onSchedule, onDuplicate, onEditActivity, onAddFollowUp }: MonthDayModalProps) {
  const items = useMemo(() => (day ? occurrencesOnDay(events, day) : []), [day, events])

  return (
    <Modal
      open={day !== null}
      onClose={onClose}
      title={day ? weekdayDate(day, true) : ''}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Button onClick={() => day && onCreate(day)}>Add</Button>
        </>
      }
    >
      {items.length === 0 ? (
        <p className="flex h-24 items-center justify-center rounded-lg border border-border px-3 text-center text-sm text-muted-foreground">
          Nothing on this day.
        </p>
      ) : (
        <ul className="rounded-lg border border-border">
          {items.map((o) => (
            <OccurrenceListRow
              key={o.id}
              occurrence={o}
              hidePast={hidePast}
              timeText={day ? dayTimeText(o, day) : null}
              onEdit={onEdit}
              onSchedule={onSchedule}
              onDuplicate={onDuplicate}
              onEditActivity={onEditActivity}
              onAddFollowUp={onAddFollowUp}
            />
          ))}
        </ul>
      )}
    </Modal>
  )
}
