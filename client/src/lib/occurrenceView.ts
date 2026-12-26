import type { Category, Goal, Occurrence, OccurrenceList, SaveOccurrenceListBody } from './types'
import { shortDate } from './dates'

export type WhenBucket = 'overdue' | 'past' | 'today' | 'planned' | 'upcoming' | 'floating' | 'nodate' | 'done' | 'skipped'

export const WHEN_ORDER: WhenBucket[] = ['overdue', 'past', 'today', 'planned', 'upcoming', 'floating', 'nodate', 'done', 'skipped']

export const WHEN_LABELS: Record<WhenBucket, string> = {
  overdue: 'Overdue',
  past: 'Past',
  today: 'Today',
  planned: 'Planned',
  upcoming: 'Upcoming',
  floating: 'Floating',
  nodate: 'No date',
  done: 'Completed',
  skipped: 'Skipped',
}

export type StatusFilter = 'open' | 'done' | 'skipped' | 'all'
export type OccurrenceGroupBy = 'when' | 'category' | 'tag' | 'goal' | 'activity' | 'source' | 'none'
export type OccurrenceSort = 'manual' | 'date' | 'latest' | 'deadline' | 'title' | 'created' | 'oldest'

export const NONE_FILTER = 'none'

export const DEFAULT_STATUS: StatusFilter = 'all'

export const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'done', label: 'Done' },
  { value: 'skipped', label: 'Skipped' },
  { value: 'all', label: 'All' },
]

export const GROUP_OPTIONS: { value: OccurrenceGroupBy; label: string }[] = [
  { value: 'when', label: 'When' },
  { value: 'category', label: 'Category' },
  { value: 'tag', label: 'Tag' },
  { value: 'goal', label: 'Goal' },
  { value: 'activity', label: 'Activity' },
  { value: 'source', label: 'Related' },
  { value: 'none', label: 'None' },
]

export const SORT_OPTIONS: { value: OccurrenceSort; label: string }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'date', label: 'Earliest' },
  { value: 'latest', label: 'Latest' },
  { value: 'deadline', label: 'Deadline' },
  { value: 'title', label: 'Title' },
  { value: 'created', label: 'Newest added' },
  { value: 'oldest', label: 'Oldest added' },
]

export interface OccurrenceFilters {
  status: StatusFilter
  /** Category and tag hold one or more picks (ids or "none"), comma-separated; any of them matches. See `splitPicks`. */
  category: string | null
  tag: string | null
  goal: string | null
  /** URL-only (never saved in a list): one activity's occurrences. */
  activity?: string | null
  /** A deadline occurrence's id: it and the sessions working toward it. */
  deadline: string | null
  search: string
}

/** Everything a list saves: the filters plus the grouping and sort. */
export interface OccurrenceView extends OccurrenceFilters {
  group: OccurrenceGroupBy
  /** One to `MAX_SORT_LEVELS` keys, each breaking the previous one's ties. */
  sort: OccurrenceSort[]
}

export const DEFAULT_GROUP: OccurrenceGroupBy = 'when'
export const DEFAULT_SORT: OccurrenceSort[] = ['manual']
export const MAX_SORT_LEVELS = 3

export const NO_FILTERS: OccurrenceFilters = {
  status: DEFAULT_STATUS,
  category: null,
  tag: null,
  goal: null,
  deadline: null,
  search: '',
}

/** The picks of a multi-pick filter value; empty means "any". */
export function splitPicks(value: string | null | undefined): string[] {
  return value ? value.split(',').filter(Boolean) : []
}

/** Adds or removes one pick. Picks are kept sorted, so equal sets are equal strings. */
export function togglePick(value: string | null, pick: string): string | null {
  const picks = splitPicks(value)
  const next = picks.includes(pick) ? picks.filter((p) => p !== pick) : [...picks, pick]
  return next.sort().join(',') || null
}

/** Parses a stored sort, dropping unknown and repeated keys; falls back to the default when nothing is left. */
export function parseSort(raw: readonly string[] | null | undefined): OccurrenceSort[] {
  const keys = (raw ?? []).filter(
    (k, i, all): k is OccurrenceSort => SORT_OPTIONS.some((o) => o.value === k) && all.indexOf(k) === i,
  )
  return keys.length > 0 ? keys.slice(0, MAX_SORT_LEVELS) : DEFAULT_SORT
}

export function viewFromList(l: OccurrenceList): OccurrenceView {
  return {
    status: l.status,
    category: l.category,
    tag: l.tag,
    goal: l.goal,
    deadline: l.deadline,
    search: l.search ?? '',
    group: l.groupBy ?? DEFAULT_GROUP,
    sort: parseSort(l.sort),
  }
}

/** A list as a calendar filter: what it is about, without its status, grouping and sort, so finished ones stay drawn. */
export function listFilters(l: OccurrenceList): OccurrenceFilters {
  const { category, tag, goal, deadline, search } = viewFromList(l)
  return { status: DEFAULT_STATUS, category, tag, goal, deadline, search }
}

export function listBody(name: string, v: OccurrenceView): SaveOccurrenceListBody {
  return {
    name: name.trim(),
    status: v.status,
    category: v.category,
    tag: v.tag,
    goal: v.goal,
    deadline: v.deadline,
    search: v.search.trim() || null,
    groupBy: v.group,
    sort: v.sort,
  }
}

/**
 * A list has no look of its own: it borrows its goal filter's icon and colour (when that goal has
 * either), else that of the first category it filters on, else null for the plain default tile.
 * "none" and deleted targets borrow nothing.
 */
export function listLook(
  l: Pick<OccurrenceList, 'goal' | 'category'>,
  goals: Pick<Goal, 'id' | 'icon' | 'color'>[],
  categories: Pick<Category, 'id' | 'icon' | 'color'>[],
): { icon: string | null; color: string | null } | null {
  const goal = goals.find((g) => g.id === l.goal)
  if (goal && (goal.icon || goal.color)) return { icon: goal.icon, color: goal.color }
  const picks = splitPicks(l.category)
  const category = categories.find((c) => picks.includes(c.id))
  if (category) return { icon: category.icon, color: category.color }
  return null
}

/** True when the filters narrow anything compared with the page's default (all, no other filter). */
export function isNarrowed(f: OccurrenceFilters): boolean {
  return activeFilterCount(f) > 0 || f.search.trim() !== ''
}

/** How many filters are set, the text search aside. */
export function activeFilterCount(f: OccurrenceFilters): number {
  return [f.status !== DEFAULT_STATUS, f.category, f.tag, f.goal, f.activity, f.deadline].filter(Boolean).length
}

/** Same filters, whatever the grouping and sort. */
export function sameFilters(a: OccurrenceFilters, b: OccurrenceFilters): boolean {
  return (
    a.status === b.status &&
    a.category === b.category &&
    a.tag === b.tag &&
    a.goal === b.goal &&
    a.deadline === b.deadline &&
    a.search.trim() === b.search.trim()
  )
}

export function sameView(a: OccurrenceView, b: OccurrenceView): boolean {
  return sameFilters(a, b) && a.group === b.group && a.sort.join() === b.sort.join()
}

export interface OccurrenceSection {
  key: string
  label: string | null
  tone?: 'overdue'
  items: Occurrence[]
}

export const NONE_BUCKET = '__none__'

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
}

function dayLabel(iso: string, now: Date): string {
  const dayStart = startOfDay(new Date(iso)).getTime()
  const todayStart = startOfDay(now)
  if (dayStart === todayStart.getTime()) return 'Today'
  if (dayStart === new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() + 1).getTime()) return 'Tomorrow'
  return shortDate(iso)
}

export function formatOccurrenceDate(o: Occurrence, now: Date = new Date()): string {
  const ref = o.startAt ?? o.endAt
  if (!ref) return ''
  const day = dayLabel(ref, now)
  if (o.isAllDay) return day
  if (o.startAt && o.endAt) return `${day}, ${formatTime(o.startAt)} - ${formatTime(o.endAt)}`
  if (o.startAt) return `${day}, ${formatTime(o.startAt)}`
  return `${day}, Due ${formatTime(o.endAt!)}`
}

export function classify(o: Occurrence, now: Date = new Date()): WhenBucket {
  if (o.status === 'done') return 'done'
  if (o.status === 'skipped') return 'skipped'
  if (o.isNoDate) return 'nodate'
  if (o.isPlanned) return 'planned'
  if (!o.startAt && !o.endAt && !o.isAllDay) return 'floating'
  if (o.isOverdue) return 'overdue'

  const ref = o.startAt ?? o.endAt
  if (!ref) return 'upcoming'
  const todayStart = startOfDay(now)
  const tomorrowStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() + 1)
  if (new Date(ref) < todayStart) return 'past'
  return new Date(ref) < tomorrowStart ? 'today' : 'upcoming'
}

export function filterOccurrences(list: Occurrence[], f: OccurrenceFilters): Occurrence[] {
  const query = f.search.trim().toLowerCase()
  const categories = splitPicks(f.category)
  const tags = splitPicks(f.tag)
  return list.filter((o) => {
    if (f.status === 'open' && o.status !== 'pending') return false
    if (f.status === 'done' && o.status !== 'done') return false
    if (f.status === 'skipped' && o.status !== 'skipped') return false

    if (categories.length > 0 && !categories.includes(o.activity.category?.id ?? NONE_FILTER)) return false

    if (
      tags.length > 0 &&
      !(o.tags.length === 0 ? tags.includes(NONE_FILTER) : o.tags.some((t) => tags.includes(t.id)))
    ) {
      return false
    }

    if (f.goal === NONE_FILTER) {
      if (o.activity.goals.length > 0) return false
    } else if (f.goal && !o.activity.goals.some((g) => g.id === f.goal)) {
      return false
    }

    if (f.activity && o.activityId !== f.activity) return false

    if (f.deadline === NONE_FILTER) {
      if (o.deadlineOccurrenceId !== null) return false
    } else if (f.deadline && o.id !== f.deadline && o.deadlineOccurrenceId !== f.deadline) {
      return false
    }

    if (query) {
      const fields = [
        o.effectiveTitle,
        o.activity.title,
        o.notes,
        o.activity.category?.name,
        ...o.tags.map((t) => t.name),
        ...o.activity.goals.map((g) => g.title),
      ]
      if (!fields.some((field) => field?.toLowerCase().includes(query))) return false
    }

    return true
  })
}

function refTime(o: Pick<Occurrence, 'startAt' | 'endAt'>): number | null {
  const ref = o.startAt ?? o.endAt
  return ref ? new Date(ref).getTime() : null
}

export function compareByDate(a: Occurrence, b: Occurrence, descending = false): number {
  const at = refTime(a)
  const bt = refTime(b)
  if (at === null && bt === null) return a.effectiveTitle.localeCompare(b.effectiveTitle)
  if (at === null) return 1
  if (bt === null) return -1
  return descending ? bt - at : at - bt
}

/**
 * The deadline an occurrence counts toward: its linked target's date, its own date when it is a target
 * itself (so a deadline sorts beside its sessions), else none.
 */
export function deadlineTime(o: Occurrence): number | null {
  if (o.deadline) return refTime(o.deadline)
  return o.linkedCount > 0 ? refTime(o) : null
}

type Compare = (a: Occurrence, b: Occurrence) => number

/** Orders by a time that may be missing; missing ones go last and tie with each other. */
function byTime(get: (o: Occurrence) => number | null, descending = false): Compare {
  return (a, b) => {
    const at = get(a)
    const bt = get(b)
    if (at === null || bt === null) return at === bt ? 0 : at === null ? 1 : -1
    return descending ? bt - at : at - bt
  }
}

const SORT_COMPARE: Record<OccurrenceSort, Compare> = {
  // Ranked occurrences first, by rank; unranked ones tie and fall to the next level.
  manual: (a, b) => {
    if (a.sortOrder !== null && b.sortOrder !== null) return a.sortOrder - b.sortOrder
    return a.sortOrder === b.sortOrder ? 0 : a.sortOrder === null ? 1 : -1
  },
  date: byTime(refTime),
  latest: byTime(refTime, true),
  deadline: byTime(deadlineTime),
  title: (a, b) => a.effectiveTitle.localeCompare(b.effectiveTitle),
  created: (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  oldest: (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
}

/** A section's row order: each sort level breaks the previous one's ties, then the section's own order. */
function sectionOrder(sort: OccurrenceSort[], fallback: Compare): Compare {
  const levels = [...sort.map((k) => SORT_COMPARE[k]), fallback]
  return (a, b) => {
    for (const compare of levels) {
      const c = compare(a, b)
      if (c !== 0) return c
    }
    return 0
  }
}

/**
 * Mirrors `OccurrenceService.ReorderAsync` for the optimistic update: the listed occurrences trade
 * the ranks they already hold, and the unranked ones take fresh ranks after every ranked occurrence.
 */
export function applyReorder(all: Occurrence[], orderedIds: string[]): Occurrence[] {
  const moving = new Set(orderedIds)
  const held = all.filter((o) => moving.has(o.id) && o.sortOrder !== null).map((o) => o.sortOrder!)
  let next = Math.max(-1, ...all.map((o) => o.sortOrder ?? -1)) + 1
  const slots = [...held]
  while (slots.length < orderedIds.length) slots.push(next++)
  slots.sort((a, b) => a - b)
  const rank = new Map(orderedIds.map((id, i) => [id, slots[i]]))
  return all.map((o) => (rank.has(o.id) ? { ...o, sortOrder: rank.get(o.id)! } : o))
}

interface Bucket {
  label: string
  /** The source's date, for the follow-up grouping's section order. */
  at: number | null
  items: Occurrence[]
}

interface BucketKey {
  key: string
  label: string
  at?: number | null
}

/**
 * One section per source: the source itself plus everything that follows up on it. The link is one
 * level deep, so every occurrence has exactly one root. The label comes from the follow-up's own
 * `source` ref, so a section is named correctly even when a filter hides the source row.
 */
function sourceKey(o: Occurrence): BucketKey {
  const root = o.source ?? (o.followUpCount > 0 ? o : null)
  if (!root) return { key: NONE_BUCKET, label: 'Not linked' }
  const iso = root.startAt ?? root.endAt
  return {
    key: root.id,
    label: iso ? `${root.effectiveTitle} - ${shortDate(iso)}` : root.effectiveTitle,
    at: iso ? new Date(iso).getTime() : null,
  }
}

function bucketKeys(o: Occurrence, by: OccurrenceGroupBy): BucketKey[] {
  if (by === 'source') return [sourceKey(o)]
  if (by === 'category') {
    return o.activity.category
      ? [{ key: o.activity.category.id, label: o.activity.category.name }]
      : [{ key: NONE_BUCKET, label: 'No category' }]
  }
  if (by === 'tag') {
    return o.tags.length
      ? o.tags.map((t) => ({ key: t.id, label: t.name }))
      : [{ key: NONE_BUCKET, label: 'No tag' }]
  }
  if (by === 'goal') {
    return o.activity.goals.length
      ? o.activity.goals.map((g) => ({ key: g.id, label: g.title }))
      : [{ key: NONE_BUCKET, label: 'No goal' }]
  }
  return [{ key: o.activityId, label: o.activity.title }]
}

export function groupOccurrences(
  list: Occurrence[],
  by: OccurrenceGroupBy,
  now: Date = new Date(),
  sort: OccurrenceSort[] = DEFAULT_SORT,
): OccurrenceSection[] {
  if (list.length === 0) return []

  if (by === 'none') {
    return [{ key: 'all', label: null, items: [...list].sort(sectionOrder(sort, (a, b) => compareByDate(a, b))) }]
  }

  if (by === 'when') {
    const buckets = new Map<WhenBucket, Occurrence[]>(WHEN_ORDER.map((k) => [k, []]))
    for (const o of list) buckets.get(classify(o, now))!.push(o)
    return WHEN_ORDER.filter((k) => buckets.get(k)!.length > 0).map((k) => ({
      key: k,
      label: WHEN_LABELS[k],
      tone: k === 'overdue' ? ('overdue' as const) : undefined,
      items: [...buckets.get(k)!].sort(
        sectionOrder(sort, (a, b) => (k === 'floating' || k === 'nodate' ? 0 : compareByDate(a, b, k === 'done' || k === 'skipped'))),
      ),
    }))
  }

  const buckets = new Map<string, Bucket>()
  for (const o of list) {
    for (const { key, label, at } of bucketKeys(o, by)) {
      if (!buckets.has(key)) buckets.set(key, { label, at: at ?? null, items: [] })
      buckets.get(key)!.items.push(o)
    }
  }

  const sections = Array.from(buckets.entries()).map(([key, b]) => ({
    key,
    label: b.label,
    at: b.at,
    items: [...b.items].sort(sectionOrder(sort, (a, c) => compareByDate(a, c))),
  }))

  // Follow-up sections run in their sources' date order (Lecture 01 before Lecture 02), undated last.
  const order = by === 'source'
    ? (a: (typeof sections)[number], b: (typeof sections)[number]) =>
        a.at === null && b.at === null ? a.label.localeCompare(b.label)
          : a.at === null ? 1 : b.at === null ? -1 : a.at - b.at
    : (a: (typeof sections)[number], b: (typeof sections)[number]) => a.label.localeCompare(b.label)
  const named = sections.filter((s) => s.key !== NONE_BUCKET).sort(order)
  return [...named, ...sections.filter((s) => s.key === NONE_BUCKET)]
}

/**
 * The deadline filter's choices: occurrences that sessions work toward, plus the selected one. Pending
 * ones first, soonest first; then the rest, latest first.
 */
export function deadlineTargets(all: Occurrence[], selected: string | null): Occurrence[] {
  const targets = all.filter((o) => o.linkedCount > 0 || o.id === selected)
  const pending = targets.filter((o) => o.status === 'pending').sort((a, b) => compareByDate(a, b))
  const rest = targets.filter((o) => o.status !== 'pending').sort((a, b) => compareByDate(a, b, true))
  return [...pending, ...rest]
}

/** True when the occurrence has anything for "See related" to show. */
export function hasRelated(o: Occurrence): boolean {
  return o.deadlineOccurrenceId !== null || o.sourceOccurrenceId !== null || o.followUpCount > 0 || o.linkedCount > 0
}

/**
 * Everything linked to `o` through either link, a section per role: its deadline target, the sessions
 * working toward that target or toward `o` itself, its source, and the follow-ups of that source or of
 * `o`. `o` itself is left out, so a session sees its fellow sessions and a follow-up its siblings.
 */
export function relatedSections(all: Occurrence[], o: Occurrence): OccurrenceSection[] {
  const byId = new Map(all.map((x) => [x.id, x]))
  const targets = new Set([o.id, o.deadlineOccurrenceId].filter((id): id is string => id !== null))
  const sources = new Set([o.id, o.sourceOccurrenceId].filter((id): id is string => id !== null))
  const others = all.filter((x) => x.id !== o.id)
  const pick = (id: string | null) => (id ? byId.get(id) : undefined)

  const sections: OccurrenceSection[] = [
    { key: 'deadline', label: 'Deadline', items: [pick(o.deadlineOccurrenceId)].filter((x) => x !== undefined) },
    { key: 'sessions', label: 'Sessions', items: others.filter((x) => x.deadlineOccurrenceId !== null && targets.has(x.deadlineOccurrenceId)) },
    { key: 'source', label: 'Related to', items: [pick(o.sourceOccurrenceId)].filter((x) => x !== undefined) },
    { key: 'related', label: 'Related', items: others.filter((x) => x.sourceOccurrenceId !== null && sources.has(x.sourceOccurrenceId)) },
  ]
  return sections
    .filter((s) => s.items.length > 0)
    .map((s) => ({ ...s, items: [...s.items].sort((a, b) => compareByDate(a, b)) }))
}
