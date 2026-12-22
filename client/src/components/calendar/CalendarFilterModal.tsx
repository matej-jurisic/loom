import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ListPlus, Search } from 'lucide-react'
import { listsApi } from '@/lib/api'
import {
  DEFAULT_GROUP,
  DEFAULT_SORT,
  NO_FILTERS,
  isNarrowed,
  sameFilters,
  viewFromList,
  type OccurrenceFilters,
  type OccurrenceView,
} from '@/lib/occurrenceView'
import type { OccurrenceList } from '@/lib/types'
import { OccurrenceFilterFields } from '@/components/events/OccurrenceFilterFields'
import { ListModal } from '@/components/lists/ListModal'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'

interface CalendarFilterModalProps {
  open: boolean
  onClose: () => void
  filters: OccurrenceFilters
  onChange: (next: OccurrenceFilters) => void
}

/** A list's filters alone: its grouping and sort mean nothing on the calendar. */
function listFilters(l: OccurrenceList): OccurrenceFilters {
  const { status, category, tag, goal, deadline, search } = viewFromList(l)
  return { status, category, tag, goal, deadline, search }
}

/** Filters what the calendar draws, live. The saved Lists double as presets. */
export function CalendarFilterModal({ open, onClose, filters, onChange }: CalendarFilterModalProps) {
  const [saveOpen, setSaveOpen] = useState(false)
  const { data: lists = [] } = useQuery({ queryKey: ['lists'], queryFn: listsApi.list, enabled: open })

  const narrowed = isNarrowed(filters)
  const view: OccurrenceView = { ...filters, group: DEFAULT_GROUP, sort: DEFAULT_SORT }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Filter calendar"
        footer={
          <>
            {narrowed && (
              <Button variant="ghost" className="mr-auto" onClick={() => onChange(NO_FILTERS)}>Clear</Button>
            )}
            <Button onClick={onClose}>Done</Button>
          </>
        }
      >
        {lists.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-medium text-foreground">Lists</p>
            <div className="flex flex-wrap gap-1.5">
              {lists.map((l) => {
                const preset = listFilters(l)
                const active = sameFilters(preset, filters)
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange(active ? NO_FILTERS : preset)}
                    className={`h-8 max-w-full truncate rounded-full border px-3 text-xs font-medium transition-colors ${
                      active
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {l.name}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">Filters</p>
            {narrowed && !lists.some((l) => sameFilters(listFilters(l), filters)) && (
              <button
                type="button"
                onClick={() => setSaveOpen(true)}
                className="flex items-center gap-1.5 text-xs font-medium text-primary transition-colors hover:text-primary/80"
              >
                <ListPlus className="h-3.5 w-3.5" strokeWidth={2} />
                Save as list
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <OccurrenceFilterFields
              value={view}
              onChange={({ group: _group, sort: _sort, ...patch }) => onChange({ ...filters, ...patch })}
              filtersOnly
            />
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                strokeWidth={2}
              />
              <input
                value={filters.search}
                maxLength={255}
                onChange={(e) => onChange({ ...filters, search: e.target.value })}
                placeholder="Search"
                className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>
        </div>
      </Modal>

      <ListModal
        open={open && saveOpen}
        onClose={() => setSaveOpen(false)}
        initial={view}
        onSaved={(l) => onChange(listFilters(l))}
      />
    </>
  )
}
