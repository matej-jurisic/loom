import type { OccurrenceGroupBy, OccurrenceSort, StatusFilter } from './occurrenceView'

export interface User {
  id: string
  username: string
  timezone: string
}

export interface AuthResponse {
  accessToken: string
  user: User
  refreshToken?: string
}

export type EventStatus = 'pending' | 'done' | 'skipped'
export type GoalStatus = 'focus' | 'active' | 'bench' | 'closed'
/** A track (a course, an ongoing area) is only active or closed, never stale, and stays out of the Goal activity strip. */
export type GoalKind = 'goal' | 'track'
export type CalendarColorBy = 'category' | 'goal'
export type ActivityKind = 'activity' | 'event'
export type RepeatUnit = 'day' | 'week' | 'month' | 'year'

export interface GoalSummary {
  id: string
  title: string
  status: GoalStatus
  kind: GoalKind
  color: string | null
  icon: string | null
}

export interface GoalOccurrenceStats {
  done: number
  skipped: number
  pending: number
}

/** One day of an ongoing goal's history. Days with nothing on them are not sent. */
export interface GoalHeatmapDay {
  date: string // yyyy-MM-dd, in the user's timezone offset by the day boundary
  done: number
  skipped: number
}

export interface GoalHeatmap {
  start: string // yyyy-MM-dd
  end: string   // yyyy-MM-dd, the server's "today"
  days: GoalHeatmapDay[]
}

export interface Goal {
  id: string
  userId: string
  title: string
  description: string | null
  notes: string | null
  status: GoalStatus
  kind: GoalKind
  endDate: string | null // yyyy-MM-dd
  color: string | null
  icon: string | null
  createdAt: string
  occurrenceStats: GoalOccurrenceStats | null
  lastOccurrenceAt: string | null
  daysSinceLastOccurrence: number | null
  heatmap: GoalHeatmap | null
  /** endDate minus the server's today: 0 on the last day, negative once passed. */
  daysUntilEnd: number | null
}

export interface CategorySummary {
  id: string
  name: string
  color: string
  icon: string | null
}

export interface Category {
  id: string
  userId: string
  name: string
  color: string
  icon: string | null
  createdAt: string
}

export interface ActivitySubtask {
  id: string
  activityId: string
  title: string
  createdAt: string
}

export interface OccurrenceSubtask {
  id: string
  occurrenceId: string
  title: string
  isDone: boolean
  dueDate: string | null // yyyy-MM-dd: a stage, due by this day
  /** Days before dueDate the stage shows its deadline on the Plan; null uses the deadline's lead. */
  planLeadDays: number | null
  /** Server-decided: unticked and its day has passed. */
  isMissed: boolean
  createdAt: string
}

export interface Tag {
  id: string
  name: string
}

/** A saved filter preset of the Occurrences page; the client applies it to the full list. */
export interface OccurrenceList {
  id: string
  name: string
  status: StatusFilter
  category: string | null
  tag: string | null
  goal: string | null
  deadline: string | null
  search: string | null
  groupBy: OccurrenceGroupBy | null
  /** Up to three keys, first wins; null is the manual order. */
  sort: OccurrenceSort[] | null
  /** A filter button on the calendar's month view. */
  isPinned: boolean
}

export type SaveOccurrenceListBody = Omit<OccurrenceList, 'id' | 'isPinned'>

export interface Activity {
  id: string
  userId: string
  title: string
  /** Marker shown beside occurrence titles on the calendar and in lists. */
  shortLabel: string | null
  categoryId: string | null
  kind: ActivityKind
  createdAt: string
  category: CategorySummary | null
  goals: GoalSummary[]
  tags: Tag[]
  subtasks: ActivitySubtask[]
  repeatEvery: number | null
  repeatUnit: RepeatUnit
  showAsOverdue: boolean
  /** Minutes before an occurrence's start (09:00 for date-only) at which to push a reminder. */
  reminders: number[]
  /** Days before a deadline that it shows on the Plan; null falls back to the Deadlines ahead setting. */
  planLeadDays: number | null
  noSessionsNeeded: boolean
  /** Hidden from pickers and the Activities list; the server refuses new occurrences on it. */
  isArchived: boolean
  /** Occurrences in the last year. Only the list endpoint fills it; single-activity responses send 0. */
  recentOccurrenceCount: number
  /** Tags a new occurrence starts with (its latest occurrence's, else all). Only the list endpoint fills it. */
  defaultTagIds?: string[] | null
  /** Timed start-to-end occurrences it has ever had. Only the list endpoint fills it. */
  timedSpanCount?: number
  /** Distinct sets of open goals its occurrences carry, latest first. Only the list endpoint fills it. */
  usedGoalSets?: GoalSummary[][] | null
}

export interface Occurrence {
  id: string
  userId: string
  activityId: string
  title: string | null
  notes: string | null
  effectiveTitle: string
  startAt: string | null
  endAt: string | null
  status: EventStatus
  isAllDay: boolean
  isPlanned: boolean
  isNoDate: boolean
  isArchived: boolean
  createdAt: string
  isOverdue: boolean
  isBehind: boolean
  subtasks: OccurrenceSubtask[]
  /** Its own goals; `activity.goals` is only what a new occurrence starts with. */
  goals: GoalSummary[]
  tags: Tag[]
  activity: Activity
  deadlineOccurrenceId: string | null
  deadline: OccurrenceRef | null
  linkedDoneCount: number
  linkedDoneMinutes: number
  /** The occurrence's own reminders; null inherits the activity's. */
  reminders: number[] | null
  effectiveReminders: number[]
  /** The occurrence's own lead time; null inherits the activity's. */
  planLeadDays: number | null
  /** Manual list position set by dragging; null sorts after every ranked occurrence. */
  sortOrder: number | null
  /** The occurrence this one follows up on. One level only: a source never has a source itself. */
  sourceOccurrenceId: string | null
  source: OccurrenceRef | null
  followUpCount: number
  followUpDoneCount: number
  followUpDoneMinutes: number
  /** Occurrences whose deadline link points here, any status. */
  linkedCount: number
  linkedAheadCount: number
  nextLinkedAt: string | null
  lastLinkedDoneAt: string | null
  linkedDoneRecently: boolean
}

/** A linked occurrence as another shows it: the deadline target or the follow-up source. */
export interface OccurrenceRef {
  id: string
  effectiveTitle: string
  startAt: string | null
  endAt: string | null
  isAllDay: boolean
  status: EventStatus
}

export interface InsightsActivity {
  activityId: string
  title: string
  categoryColor: string | null
  timeMinutes: number
  count: number
}

export interface InsightsCategory {
  categoryId: string | null
  name: string | null
  color: string | null
  icon: string | null
  done: number
  timeMinutes: number
}

export interface InsightsGoal {
  goalId: string
  title: string
  color: string | null
  icon: string | null
  done: number
  timeMinutes: number
  skipped: number
}

export interface InsightsTag {
  tagId: string
  name: string
  done: number
  timeMinutes: number
}

export interface InsightsSummary {
  timeMinutes: number
  done: number
  activeDays: number
  previousTimeMinutes: number
  previousDone: number
}

export interface Insights {
  summary: InsightsSummary
  activities: InsightsActivity[]
  categories: InsightsCategory[]
  goals: InsightsGoal[]
  tags: InsightsTag[]
}

export interface UserSettings {
  userId: string
  maxFocusGoals: number
  dayBoundaryTime: string // "HH:mm"
  timezone: string // IANA id
  calendarColorBy: CalendarColorBy
  dailyDigestTime: string | null // "HH:mm", null = off
  deadlineHorizonDays: number | null // null = every upcoming deadline
}

export interface WebhookSubscription {
  id: string
  name: string
  url: string
  categoryIds: string[]
  goalIds: string[]
  activityIds: string[]
  tagIds: string[]
  pendingCount: number
  failedCount: number
  lastError: string | null
  lastDeliveredAt: string | null
  createdAt: string
}

/** On update a blank secret keeps the stored one. */
export interface SaveWebhookRequest {
  name: string
  url: string
  secret: string | null
  categoryIds: string[]
  goalIds: string[]
  activityIds: string[]
  tagIds: string[]
}
