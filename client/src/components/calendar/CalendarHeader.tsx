import type { RefObject } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, FoldVertical, ListFilter, Paintbrush, Plus, SlidersHorizontal, UnfoldVertical } from 'lucide-react'
import { ICON_MAP } from '@/components/categories/categoryIcons'
import { DatePicker } from '@/components/ui/DateTimePicker'
import { VIEW_OPTIONS, compactTitle, formatDateInput, pageTitle } from '@/lib/calendarDates'
import type { ViewMode } from '@/lib/calendarDates'
import { categoriesApi, goalsApi, listsApi } from '@/lib/api'
import { NO_FILTERS, isNarrowed, listFilters, listLook, sameFilters, type OccurrenceFilters } from '@/lib/occurrenceView'

const PREV_LABEL: Record<ViewMode, string> = { '3day': 'Back 3 days', week: 'Back 7 days', month: 'Previous month' }
const NEXT_LABEL: Record<ViewMode, string> = { '3day': 'Forward 3 days', week: 'Forward 7 days', month: 'Next month' }

interface CalendarHeaderProps {
  view: ViewMode
  days: Date[]
  current: Date
  /** The earliest day to show (YYYY-MM-DD), and whether the view is already there. Unset: no limit. */
  minDate?: string
  atStart: boolean
  compact: boolean
  datePopOpen: boolean
  onDatePopOpenChange: (open: boolean) => void
  datePopRef: RefObject<HTMLDivElement | null>
  onPrev: () => void
  onNext: () => void
  onPrevDay: () => void
  onNextDay: () => void
  onToday: () => void
  onPickDate: (d: Date) => void
  onToggleCompact: () => void
  onChangeView: (v: ViewMode) => void
  onCreate: () => void
  paletteOpen: boolean
  onTogglePalette: () => void
  onOpenFilter: () => void
  filters: OccurrenceFilters
  onChangeFilters: (next: OccurrenceFilters) => void
}

export function CalendarHeader({
  view,
  days,
  current,
  minDate,
  atStart,
  compact,
  datePopOpen,
  onDatePopOpenChange,
  datePopRef,
  onPrev,
  onNext,
  onPrevDay,
  onNextDay,
  onToday,
  onPickDate,
  onToggleCompact,
  onChangeView,
  onCreate,
  paletteOpen,
  onTogglePalette,
  onOpenFilter,
  filters,
  onChangeFilters,
}: CalendarHeaderProps) {
  const filtered = isNarrowed(filters)
  const isMonth = view === 'month'
  const { data: lists = [] } = useQuery({ queryKey: ['lists'], queryFn: listsApi.list, enabled: isMonth })
  const { data: goals = [] } = useQuery({ queryKey: ['goals'], queryFn: () => goalsApi.list(), enabled: isMonth })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: categoriesApi.list, enabled: isMonth })
  const pinned = isMonth ? lists.filter((l) => l.isPinned) : []

  return (
      <header className="relative flex h-[57px] shrink-0 items-center gap-2 border-b border-border px-4 md:gap-3 md:px-6">
        {/* Mobile: date popup trigger */}
        <div className="sm:hidden relative flex-1 min-w-0" ref={datePopRef}>
          <button
            onClick={() => onDatePopOpenChange(!datePopOpen)}
            className="flex max-w-full items-center gap-1 text-sm font-semibold text-foreground hover:text-muted-foreground transition-colors"
          >
            <span className="truncate">{compactTitle(view, days)}</span>
            <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${datePopOpen ? 'rotate-180' : ''}`} strokeWidth={2} />
          </button>
          {datePopOpen && (
            <div className="absolute left-0 top-full z-50 mt-2 w-64 rounded-xl border border-border bg-card shadow-pop p-3 flex flex-col gap-2">
              {/* Current selection */}
              <p className="text-sm font-semibold text-foreground">{pageTitle(view, days)}</p>
              {/* Nav row */}
              <div className="flex items-center gap-1">
                <button
                  onClick={onPrev}
                  disabled={atStart}
                  aria-label={PREV_LABEL[view]}
                  className="disabled:pointer-events-none disabled:opacity-30 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  {view === 'month' ? <ChevronLeft className="h-4 w-4" strokeWidth={2} /> : <ChevronsLeft className="h-4 w-4" strokeWidth={2} />}
                </button>
                {view !== 'month' && (
                  <button
                    onClick={onPrevDay}
                    disabled={atStart}
                    aria-label="Back 1 day"
                    className="disabled:pointer-events-none disabled:opacity-30 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  >
                    <ChevronLeft className="h-4 w-4" strokeWidth={2} />
                  </button>
                )}
                <div className="flex-1" />
                {view !== 'month' && (
                  <button
                    onClick={onNextDay}
                    aria-label="Forward 1 day"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  >
                    <ChevronRight className="h-4 w-4" strokeWidth={2} />
                  </button>
                )}
                <button
                  onClick={onNext}
                  aria-label={NEXT_LABEL[view]}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  {view === 'month' ? <ChevronRight className="h-4 w-4" strokeWidth={2} /> : <ChevronsRight className="h-4 w-4" strokeWidth={2} />}
                </button>
              </div>
              {/* Today + date picker row */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => { onToday(); onDatePopOpenChange(false) }}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-md border border-border text-xs text-foreground hover:bg-muted transition-colors"
                >
                  <CalendarCheck className="h-3.5 w-3.5" strokeWidth={2} />
                  Today
                </button>
                <DatePicker
                  compact
                  clearable={false}
                  min={minDate}
                  value={formatDateInput(current)}
                  onChange={(v) => {
                    const d = new Date(v + 'T00:00:00')
                    if (!isNaN(d.getTime())) { onPickDate(d); onDatePopOpenChange(false) }
                  }}
                  className="flex-1 border-border"
                />
              </div>
            </div>
          )}
        </div>

        {/* Desktop: nav + title */}
        <div className="hidden sm:flex items-center gap-0.5">
          <button
            onClick={onPrev}
            disabled={atStart}
            aria-label={PREV_LABEL[view]}
            className="disabled:pointer-events-none disabled:opacity-30 flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            {view === 'month' ? (
              <ChevronLeft className="h-4 w-4" strokeWidth={2} />
            ) : (
              <ChevronsLeft className="h-4 w-4" strokeWidth={2} />
            )}
          </button>
          {view !== 'month' && (
            <>
              <button
                onClick={onPrevDay}
                disabled={atStart}
                aria-label="Back 1 day"
                className="disabled:pointer-events-none disabled:opacity-30 hidden md:flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={2} />
              </button>
              <button
                onClick={onNextDay}
                aria-label="Forward 1 day"
                className="hidden md:flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={2} />
              </button>
            </>
          )}
          <button
            onClick={onNext}
            aria-label={NEXT_LABEL[view]}
            className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            {view === 'month' ? (
              <ChevronRight className="h-4 w-4" strokeWidth={2} />
            ) : (
              <ChevronsRight className="h-4 w-4" strokeWidth={2} />
            )}
          </button>
        </div>

        <h1 className="hidden sm:block min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
          {pageTitle(view, days)}
        </h1>

        <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
          <button
            onClick={onToday}
            className="hidden sm:flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted transition-colors"
          >
            <CalendarCheck className="h-3.5 w-3.5" strokeWidth={2} />
          </button>

          <div className="hidden sm:block">
            <DatePicker
              compact
              clearable={false}
              min={minDate}
                  value={formatDateInput(current)}
              onChange={(v) => {
                const d = new Date(v + 'T00:00:00')
                if (!isNaN(d.getTime())) onPickDate(d)
              }}
              className="border-border"
            />
          </div>

          {view !== 'month' && (
          <button
            onClick={onToggleCompact}
            aria-pressed={compact}
            title={compact ? 'Show the full day' : 'Collapse empty hours'}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border transition-colors ${
              compact ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            {compact
              ? <UnfoldVertical className="h-3.5 w-3.5" strokeWidth={2} />
              : <FoldVertical className="h-3.5 w-3.5" strokeWidth={2} />}
          </button>
          )}

          {view !== 'month' && (
          <button
            onClick={onTogglePalette}
            aria-pressed={paletteOpen}
            title="Activity palette"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border transition-colors ${
              paletteOpen ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <Paintbrush className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
          )}

          {pinned.map((l) => {
            const look = listLook(l, goals, categories)
            const Icon = (look?.icon && ICON_MAP[look.icon]) || ListFilter
            const preset = listFilters(l)
            const active = sameFilters(preset, filters)
            return (
              <button
                key={l.id}
                onClick={() => onChangeFilters(active ? NO_FILTERS : preset)}
                aria-pressed={active}
                aria-label={l.name}
                title={l.name}
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
                  active
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={2} style={look?.color ? { color: look.color } : undefined} />
              </button>
            )
          })}

          <button
            onClick={onOpenFilter}
            aria-label={filtered ? 'Filters, active' : 'Filters'}
            title="Filters"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border transition-colors ${
              filtered
                ? 'border-primary text-primary'
                : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={2} />
          </button>

          {/* Below sm there is no room for this: the bottom bar's Calendar tab steps through the views. */}
          <div role="group" aria-label="Calendar range" className="hidden sm:flex h-8 shrink-0 items-center overflow-hidden rounded-md border border-border">
            {VIEW_OPTIONS.map(({ value, label }) => (
              <button
                key={value}
                onClick={() => onChangeView(value)}
                aria-pressed={view === value}
                className={`h-full px-2.5 text-xs transition-colors ${value === '3day' ? 'md:hidden' : ''} ${
                  view === value
                    ? 'bg-muted text-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            onClick={onCreate}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted transition-colors"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          </button>

        </div>
      </header>
  )
}
