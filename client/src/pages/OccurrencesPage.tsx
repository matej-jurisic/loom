import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ChevronDown,
  ChevronLeft,
  CircleDashed,
  ListChecks,
  ListPlus,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { categoriesApi, goalsApi, listsApi, occurrencesApi, tagsApi } from '@/lib/api'
import { invalidateLists, invalidateOccurrences } from '@/lib/invalidate'
import { WIDE_QUERY, useMediaQuery } from '@/lib/useMediaQuery'
import { toastError } from '@/store/toasts'
import type { Activity, Occurrence, OccurrenceList, OccurrenceRef } from '@/lib/types'
import {
  DEFAULT_GROUP,
  DEFAULT_STATUS,
  GROUP_OPTIONS,
  activeFilterCount,
  applyReorder,
  STATUS_OPTIONS,
  filterOccurrences,
  formatOccurrenceDate,
  groupOccurrences,
  isNarrowed,
  listBody,
  parseSort,
  sameView,
  viewFromList,
  type OccurrenceGroupBy,
  type OccurrenceSort,
  type OccurrenceView,
  type StatusFilter,
} from '@/lib/occurrenceView'
import { BulkEditModal } from '@/components/events/BulkEditModal'
import { ActivityModal } from '@/components/activities/ActivityModal'
import { EventModal } from '@/components/events/EventModal'
import { OccurrenceFilterFields } from '@/components/events/OccurrenceFilterFields'
import { OccurrenceListRow, type RowDrag } from '@/components/events/OccurrenceListRow'
import { SortableOccurrenceList } from '@/components/events/SortableOccurrenceList'
import { useListPin } from '@/lib/useListPin'
import { ListModal } from '@/components/lists/ListModal'
import { PageHeader } from '@/components/layout/PageHeader'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'

const GROUP_KEY = 'loom-occurrences-group'
const SORT_KEY = 'loom-occurrences-sort'

function stored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function storedGroupBy(): OccurrenceGroupBy {
  const saved = stored(GROUP_KEY)
  return GROUP_OPTIONS.some((g) => g.value === saved) ? (saved as OccurrenceGroupBy) : DEFAULT_GROUP
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Just isn't remembered.
  }
}

function parseStatus(raw: string | null): StatusFilter {
  return STATUS_OPTIONS.some((s) => s.value === raw) ? (raw as StatusFilter) : DEFAULT_STATUS
}

const URL_FILTERS = ['status', 'category', 'tag', 'goal', 'activity', 'deadline'] as const

/**
 * `/occurrences/all`: every occurrence. Status, category, tag, goal and deadline filters live in the URL so
 * other pages can link here pre-filtered; the grouping and sort are remembered in localStorage.
 */
export function AllOccurrencesPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [group, setGroup] = useState<OccurrenceGroupBy>(storedGroupBy)
  const [sort, setSort] = useState<OccurrenceSort[]>(() => parseSort(stored(SORT_KEY)?.split(',')))
  const [search, setSearch] = useState('')
  const [saveOpen, setSaveOpen] = useState(false)

  const view: OccurrenceView = {
    status: parseStatus(params.get('status')),
    category: params.get('category'),
    tag: params.get('tag'),
    goal: params.get('goal'),
    activity: params.get('activity'),
    deadline: params.get('deadline'),
    search,
    group,
    sort,
  }

  function update(patch: Partial<OccurrenceView>) {
    if (patch.group !== undefined) {
      setGroup(patch.group)
      remember(GROUP_KEY, patch.group)
    }
    if (patch.sort !== undefined) {
      setSort(patch.sort)
      remember(SORT_KEY, patch.sort.join(','))
    }
    if (patch.search !== undefined) setSearch(patch.search)
    if (URL_FILTERS.some((k) => k in patch)) {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const k of URL_FILTERS) {
            if (!(k in patch)) continue
            const value = patch[k]
            if (!value || (k === 'status' && value === DEFAULT_STATUS)) next.delete(k)
            else next.set(k, value)
          }
          return next
        },
        { replace: true },
      )
    }
  }

  const narrowed = isNarrowed(view)

  return (
    <>
      <OccurrencesView
        title="All occurrences"
        view={view}
        onChange={update}
        footer={
          narrowed && (
            <>
              <button
                onClick={() => setSaveOpen(true)}
                className="flex items-center gap-1.5 text-xs font-medium text-primary transition-colors hover:text-primary/80"
              >
                <ListPlus className="h-3.5 w-3.5" strokeWidth={2} />
                Save as list
              </button>
              <button
                onClick={() => {
                  setSearch('')
                  setParams({}, { replace: true })
                }}
                className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                Reset filters
              </button>
            </>
          )
        }
        emptyMessage={narrowed ? 'Nothing matches these filters' : 'Nothing open right now'}
      />
      <ListModal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        initial={view}
        onSaved={(l) => navigate(`/occurrences/lists/${l.id}`)}
      />
    </>
  )
}

/** `/occurrences/lists/:id`: one saved list, with its filters editable in place and savable back. */
export function OccurrenceListPage() {
  const { id } = useParams()
  const { data: lists, isFetching } = useQuery({ queryKey: ['lists'], queryFn: listsApi.list })
  const list = lists?.find((l) => l.id === id)

  // A list that was just created is missing until the refetch lands, so only a settled query means it's gone.
  if (!list && isFetching) {
    return (
      <div className="flex flex-1 justify-center py-16">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    )
  }
  if (!list) return <Navigate to="/occurrences" replace />
  return <ListView key={list.id} list={list} />
}

function ListView({ list }: { list: OccurrenceList }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const saved = viewFromList(list)
  const [view, setView] = useState<OccurrenceView>(saved)
  const [editOpen, setEditOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Picks up a server-side change (the edit modal, or "Save to list") without remounting. A change to
  // anything but the filters (name, pin) keeps unsaved edits.
  const [syncedList, setSyncedList] = useState(list)
  if (syncedList !== list) {
    setSyncedList(list)
    if (!sameView(viewFromList(syncedList), saved)) setView(saved)
  }

  const dirty = !sameView(view, saved)
  const pinItem = useListPin()

  const saveMutation = useMutation({
    mutationFn: () => listsApi.update(list.id, listBody(list.name, view)),
    onSuccess: () => invalidateLists(qc),
    onError: (err) => toastError(err, 'Could not save the list.'),
  })

  const deleteMutation = useMutation({
    mutationFn: () => listsApi.delete(list.id),
    onSuccess: () => {
      invalidateLists(qc)
      navigate('/occurrences', { replace: true })
    },
    onError: (err) => toastError(err, 'Could not delete the list.'),
  })

  return (
    <>
      <OccurrencesView
        title={list.name}
        view={view}
        onChange={(patch) => setView((v) => ({ ...v, ...patch }))}
        menu={
          <ActionMenu
            ariaLabel={`Actions for ${list.name}`}
            iconClassName="h-3.5 w-3.5"
            triggerClassName="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-muted"
            items={[
              { icon: Pencil, label: 'Edit', onClick: () => setEditOpen(true) },
              pinItem(list),
              'separator',
              { icon: Trash2, label: 'Delete', onClick: () => setConfirmDelete(true), destructive: true },
            ]}
          />
        }
        footer={
          dirty && (
            <>
              <button
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
                className="text-xs font-medium text-primary transition-colors hover:text-primary/80 disabled:opacity-50"
              >
                Save to list
              </button>
              <button
                onClick={() => setView(saved)}
                className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                Revert
              </button>
            </>
          )
        }
        emptyMessage={dirty ? 'Nothing matches these filters' : 'Nothing in this list right now'}
      />
      <ListModal open={editOpen} onClose={() => setEditOpen(false)} list={list} />
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
        title="Delete list?"
        message={`"${list.name}" is removed. Its occurrences stay.`}
      />
    </>
  )
}

interface OccurrencesViewProps {
  title: string
  view: OccurrenceView
  onChange: (patch: Partial<OccurrenceView>) => void
  /** Extra header control beside the New button. */
  menu?: ReactNode
  /** Row under the search and filters, shown only when it has content (save / reset actions). */
  footer?: ReactNode
  emptyMessage: string
}

function OccurrencesView({ title, view, onChange, menu, footer, emptyMessage }: OccurrencesViewProps) {
  const qc = useQueryClient()
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [filtersOpen, setFiltersOpen] = useState(false)
  const isWide = useMediaQuery(WIDE_QUERY)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Occurrence | undefined>()
  const [duplicating, setDuplicating] = useState<Occurrence | undefined>()
  const [followUpOf, setFollowUpOf] = useState<OccurrenceRef | undefined>()
  const [scheduleMode, setScheduleMode] = useState(false)
  const [createFor, setCreateFor] = useState<Activity | undefined>()

  // Multi-select: the page swaps row actions for checkboxes and a bottom action bar.
  const [selecting, setSelecting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)

  const { data: occurrences = [], isLoading } = useQuery({
    queryKey: ['events', 'all'],
    queryFn: () => occurrencesApi.list(),
  })

  const reorderMutation = useMutation({
    mutationFn: (ids: string[]) => occurrencesApi.reorder(ids),
    // Optimistic: the row stays where it was dropped instead of jumping back until the refetch.
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: ['events', 'all'] })
      const snapshot = qc.getQueryData<Occurrence[]>(['events', 'all'])
      if (snapshot) qc.setQueryData(['events', 'all'], applyReorder(snapshot, ids))
      return { snapshot }
    },
    onError: (err, _ids, ctx) => {
      if (ctx?.snapshot) qc.setQueryData(['events', 'all'], ctx.snapshot)
      toastError(err, 'Could not save the order.')
    },
    onSettled: () => invalidateOccurrences(qc),
  })

  const [editingActivity, setEditingActivity] = useState<Activity | undefined>()

  const { data: goals = [] } = useQuery({
    queryKey: ['goals'],
    queryFn: () => goalsApi.list(),
    enabled: editingActivity !== undefined,
  })
  const { data: categories = [] } = useQuery({
    queryKey: ['categories'],
    queryFn: () => categoriesApi.list(),
    enabled: editingActivity !== undefined,
  })
  const { data: tags = [] } = useQuery({
    queryKey: ['tags'],
    queryFn: () => tagsApi.list(),
    enabled: editingActivity !== undefined,
  })

  function openEditActivity(a: Activity) {
    setEditingActivity(a)
  }

  function toggleCollapsed(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function openCreate(activity?: Activity) {
    setCreateFor(activity)
    setEditing(undefined)
    setDuplicating(undefined)
    setFollowUpOf(undefined)
    setScheduleMode(false)
    setModalOpen(true)
  }

  function openEdit(o: Occurrence) {
    setCreateFor(undefined)
    setEditing(o)
    setDuplicating(undefined)
    setFollowUpOf(undefined)
    setScheduleMode(false)
    setModalOpen(true)
  }

  function openDuplicate(o: Occurrence) {
    setCreateFor(undefined)
    setEditing(undefined)
    setFollowUpOf(undefined)
    setDuplicating(o)
    setScheduleMode(false)
    setModalOpen(true)
  }

  function openFollowUp(source: OccurrenceRef) {
    setCreateFor(undefined)
    setEditing(undefined)
    setDuplicating(undefined)
    setFollowUpOf(source)
    setScheduleMode(false)
    setModalOpen(true)
  }

  function openSchedule(o: Occurrence) {
    setCreateFor(undefined)
    setEditing(o)
    setDuplicating(undefined)
    setFollowUpOf(undefined)
    setScheduleMode(true)
    setModalOpen(true)
  }

  const { status, category, tag, goal, activity, deadline, search, group, sort } = view
  const visible = useMemo(
    () => filterOccurrences(occurrences, { status, category, tag, goal, activity, deadline, search }),
    [occurrences, status, category, tag, goal, activity, deadline, search],
  )
  const sections = useMemo(() => groupOccurrences(visible, group, new Date(), sort), [visible, group, sort])

  // Only rows the filters still show count, so an edit never reaches one that was filtered away.
  const picked = useMemo(() => visible.filter((o) => selected.has(o.id)), [visible, selected])

  function toggleSelected(items: Occurrence[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev)
      for (const o of items) {
        if (on) next.add(o.id)
        else next.delete(o.id)
      }
      return next
    })
  }

  function stopSelecting() {
    setSelecting(false)
    setSelected(new Set())
  }

  function renderRow(o: Occurrence, drag?: RowDrag) {
    return (
      <OccurrenceListRow
        occurrence={o}
        timeText={formatOccurrenceDate(o) || null}
        onEdit={openEdit}
        onSchedule={openSchedule}
        onDuplicate={openDuplicate}
        onEditActivity={openEditActivity}
        onAddFollowUp={openFollowUp}
        drag={drag}
        select={selecting ? { selected: selected.has(o.id), onToggle: () => toggleSelected([o], !selected.has(o.id)) } : undefined}
      />
    )
  }

  const filterCount = activeFilterCount(view)

  const searchBox = (
    <div className="relative flex-1">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
        strokeWidth={2}
      />
      <input
        type="text"
        value={search}
        onChange={(e) => onChange({ search: e.target.value })}
        placeholder="Search..."
        className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      />
      {search && (
        <button
          onClick={() => onChange({ search: '' })}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      )}
    </div>
  )

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <PageHeader
        title={title}
        leading={
          <Link
            to="/occurrences"
            aria-label="Back to lists"
            className="-ml-1.5 flex h-8 w-8 items-center justify-center rounded-md md:hidden text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={2} />
          </Link>
        }
        action={
          selecting ? (
            <button
              onClick={stopSelecting}
              className="flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              Done
            </button>
          ) : (
            <div className="flex items-center gap-2">
              {menu}
              {occurrences.length > 0 && (
                <button
                  onClick={() => setSelecting(true)}
                  aria-label="Select occurrences"
                  title="Select occurrences"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-muted"
                >
                  <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
              <button
                onClick={() => openCreate()}
                aria-label="New occurrence"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-muted"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </div>
          )
        }
      />

      {/* From xl the search and filters are a column of their own, so they hold still while the list scrolls. */}
      <div className="flex min-h-0 flex-1 flex-col xl:flex-row">
        {isWide ? (
          <aside className="order-last w-[300px] shrink-0 divide-y divide-border overflow-y-auto border-l border-border">
            <div className="flex p-5">{searchBox}</div>
            <OccurrenceFilterFields value={view} onChange={onChange} stacked />
            {footer && <div className="flex items-center justify-between gap-3 px-6 py-4">{footer}</div>}
          </aside>
        ) : (
          <div className="shrink-0 border-b border-border px-4 py-3 md:px-6">
            <div className="mx-auto flex max-w-2xl flex-col gap-2.5">
              <div className="flex gap-2">
                {searchBox}
                <button
                  onClick={() => setFiltersOpen((v) => !v)}
                  aria-expanded={filtersOpen}
                  aria-label="Filters"
                  className={`flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                    filtersOpen || filterCount > 0
                      ? 'border-primary text-primary'
                      : 'border-border text-muted-foreground hover:bg-muted'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={2} />
                  Filters
                  {filterCount > 0 && (
                    <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                      {filterCount}
                    </span>
                  )}
                </button>
              </div>

              {filtersOpen && <OccurrenceFilterFields value={view} onChange={onChange} />}

              {footer && <div className="flex items-center justify-between gap-3">{footer}</div>}
            </div>
          </div>
        )}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-6 md:py-6 xl:p-0">
            <div className="mx-auto max-w-2xl xl:max-w-none">
              {isLoading ? (
                <div className="flex justify-center py-16">
                  <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                </div>
              ) : sections.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-16 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <CircleDashed className="h-6 w-6" strokeWidth={1.5} />
                  </div>
                  <p className="text-sm font-medium text-foreground">{emptyMessage}</p>
                  <button
                    onClick={() => openCreate()}
                    className="flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    New
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-4 xl:gap-0 xl:divide-y xl:divide-border">
                  {sections.map((section) => {
                    const collapseKey = `${group}:${section.key}`
                    const isCollapsed = collapsed.has(collapseKey)
                    const sectionActivity = group === 'activity' ? section.items[0].activity : null
                    const sectionSelected = section.items.every((o) => selected.has(o.id))
                    const canAdd = !selecting && sectionActivity !== null && sectionActivity.kind !== 'event' && !sectionActivity.isArchived
                    return (
                      <div key={section.key} className="xl:p-5">
                        {section.label !== null && (
                          <div className="mb-2 flex items-center gap-1">
                            <button
                              onClick={() => toggleCollapsed(collapseKey)}
                              aria-expanded={!isCollapsed}
                              className={`flex min-w-0 flex-1 items-center gap-1.5 px-1 text-xs font-semibold uppercase tracking-wide transition-colors hover:text-foreground ${
                                section.tone === 'overdue' ? 'text-destructive' : 'text-muted-foreground'
                              }`}
                            >
                              <ChevronDown
                                className={`h-3 w-3 shrink-0 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                                strokeWidth={2.5}
                              />
                              <span className="truncate" title={section.label}>{section.label}</span>
                              <span className="font-normal opacity-60">{section.items.length}</span>
                            </button>
                            {selecting && (
                              <button
                                onClick={() => toggleSelected(section.items, !sectionSelected)}
                                className="shrink-0 px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                              >
                                {sectionSelected ? 'Clear' : 'Select all'}
                              </button>
                            )}
                            {canAdd && (
                              <button
                                onClick={() => openCreate(sectionActivity)}
                                aria-label={`New ${sectionActivity.title} occurrence`}
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                              >
                                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                              </button>
                            )}
                          </div>
                        )}
                        {!isCollapsed && (
                          <div className="rounded-lg border border-border">
                            {/* Dragging sets the manual order, so it is only offered while that order leads. */}
                            {sort[0] === 'manual' && !selecting ? (
                              <SortableOccurrenceList
                                items={section.items}
                                onReorder={(ids) => reorderMutation.mutate(ids)}
                                renderRow={renderRow}
                              />
                            ) : (
                              <ul>{section.items.map((o) => <Fragment key={o.id}>{renderRow(o)}</Fragment>)}</ul>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>

          {selecting && (
            <div className="shrink-0 border-t border-border bg-background px-4 py-2.5 md:px-6">
              <div className="mx-auto flex max-w-2xl items-center gap-2 xl:max-w-none">
                <button
                  onClick={() => toggleSelected(visible, picked.length < visible.length)}
                  className="shrink-0 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  {visible.length > 0 && picked.length === visible.length ? 'Clear' : 'Select all'}
                </button>
                <span className="shrink-0 text-xs text-muted-foreground">{picked.length} selected</span>
                <button
                  onClick={() => setBulkOpen(true)}
                  disabled={picked.length === 0}
                  className="ml-auto flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                >
                  <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
                  Edit
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {bulkOpen && (
        <BulkEditModal
          onClose={() => setBulkOpen(false)}
          occurrences={picked}
          onApplied={() => setSelected(new Set())}
        />
      )}

      <EventModal
        key={`${editing?.id ?? duplicating?.id ?? followUpOf?.id ?? createFor?.id ?? 'new'}-${duplicating ? 'dup' : followUpOf ? 'follow' : scheduleMode}`}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        occurrence={editing}
        duplicateFrom={duplicating}
        followUpOf={followUpOf}
        defaultActivity={createFor}
        focusStartAt={scheduleMode}
        scheduleOnly={scheduleMode}
      />

      <ActivityModal
        key={editingActivity?.id ?? 'none'}
        open={editingActivity !== undefined}
        onClose={() => setEditingActivity(undefined)}
        activity={editingActivity}
        goals={goals}
        categories={categories}
        tags={tags}
      />
    </div>
  )
}
