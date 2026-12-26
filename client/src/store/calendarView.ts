import { create } from 'zustand'
import { VIEW_OPTIONS } from '@/lib/calendarDates'
import type { ViewMode } from '@/lib/calendarDates'
import { useMediaQuery } from '@/lib/useMediaQuery'

const KEY = 'loom-calendar-view'
/** Tailwind's `md`, where the sidebar replaces the bottom bar and the 3-day view gives way to the week. */
const DESKTOP_QUERY = '(min-width: 48rem)'

interface CalendarViewState {
  view: ViewMode
  setView: (view: ViewMode) => void
  /** Step to the next view: tapping Calendar in the bottom bar while already on it. */
  cycle: () => void
}

export const useCalendarViewStore = create<CalendarViewState>((set, get) => ({
  view: VIEW_OPTIONS.find((o) => o.value === localStorage.getItem(KEY))?.value ?? '3day',
  setView: (view) => {
    localStorage.setItem(KEY, view)
    set({ view })
  },
  cycle: () => {
    const idx = VIEW_OPTIONS.findIndex((o) => o.value === get().view)
    get().setView(VIEW_OPTIONS[(idx + 1) % VIEW_OPTIONS.length].value)
  },
}))

/** The view to draw: the saved one, except that desktop has no 3-day view. */
export function useCalendarView(): ViewMode {
  const view = useCalendarViewStore((s) => s.view)
  const desktop = useMediaQuery(DESKTOP_QUERY)
  return desktop && view === '3day' ? 'week' : view
}
