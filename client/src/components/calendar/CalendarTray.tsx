import { useLayoutEffect } from 'react'
import type { ReactNode, RefObject } from 'react'
import type { Occurrence } from '@/lib/types'
import { DueRow, FloatingTasksRow, UpcomingRow } from './TrayPillRow'
import type { FloatingDragInfo } from './TrayPillRow'

interface CalendarTrayProps {
  trayRef: RefObject<HTMLDivElement | null>
  showLists: boolean
  trayDragActive: boolean
  overduePastItems: Occurrence[]
  upcomingDueItems: Occurrence[]
  floatingTasks: Occurrence[]
  floatRowRef: RefObject<HTMLDivElement | null>
  floatHighlighted: boolean
  movingEventId: string | null
  pendingDragId: string | null
  onTaskClick: (o: Occurrence) => void
  onRescheduleDragStart: (info: FloatingDragInfo, o: Occurrence) => void
  onFloatDragStart: (info: FloatingDragInfo, o: Occurrence) => void
  /** Fed the tray's height as it changes, and 0 once it is gone. */
  onHeightChange?: (px: number) => void
  dayHeaders?: ReactNode
  allDayRow?: ReactNode
}

export function CalendarTray({
  trayRef,
  showLists,
  trayDragActive,
  overduePastItems,
  upcomingDueItems,
  floatingTasks,
  floatRowRef,
  floatHighlighted,
  movingEventId,
  pendingDragId,
  onTaskClick,
  onRescheduleDragStart,
  onFloatDragStart,
  onHeightChange,
  dayHeaders,
  allDayRow,
}: CalendarTrayProps) {
  useLayoutEffect(() => {
    const el = trayRef.current
    if (!el || !onHeightChange) return
    const ro = new ResizeObserver(() => onHeightChange(el.offsetHeight))
    ro.observe(el)
    return () => {
      ro.disconnect()
      onHeightChange(0)
    }
  }, [trayRef, onHeightChange])

  return (
    <div ref={trayRef} className="sticky top-0 z-40 bg-background">
      {showLists && (
        <div className="calendar-tray">
          <DueRow
            tasks={overduePastItems}
            onTaskClick={onTaskClick}
            onDragStart={onRescheduleDragStart}
            faded={trayDragActive}
            movingEventId={movingEventId}
            pendingDragId={pendingDragId}
          />
          <UpcomingRow
            tasks={upcomingDueItems}
            onTaskClick={onTaskClick}
            onDragStart={onRescheduleDragStart}
            faded={trayDragActive}
            movingEventId={movingEventId}
            pendingDragId={pendingDragId}
          />
          <FloatingTasksRow
            tasks={floatingTasks}
            onTaskClick={onTaskClick}
            onDragStart={onFloatDragStart}
            rowRef={floatRowRef}
            isHighlighted={floatHighlighted}
            dragActive={trayDragActive}
            movingEventId={movingEventId}
            pendingDragId={pendingDragId}
          />
        </div>
      )}
      {dayHeaders}
      {allDayRow && <div className="calendar-all-day">{allDayRow}</div>}
    </div>
  )
}
