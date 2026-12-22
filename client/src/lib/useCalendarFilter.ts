import { useState } from 'react'
import { NO_FILTERS, STATUS_OPTIONS, type OccurrenceFilters } from '@/lib/occurrenceView'

const KEY = 'loom-calendar-filter'

function load(): OccurrenceFilters {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<OccurrenceFilters>
    const merged = { ...NO_FILTERS, ...saved }
    return STATUS_OPTIONS.some((s) => s.value === merged.status) ? merged : NO_FILTERS
  } catch {
    return NO_FILTERS
  }
}

/** The calendar's filters, remembered on this device until cleared. */
export function useCalendarFilter(): [OccurrenceFilters, (next: OccurrenceFilters) => void] {
  const [filters, setFilters] = useState(load)
  function update(next: OccurrenceFilters) {
    setFilters(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // Just isn't remembered.
    }
  }
  return [filters, update]
}
