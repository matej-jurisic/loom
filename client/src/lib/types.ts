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
export type CheckpointStatus = 'pending' | 'reached'
export type CheckpointSize = 'tiny' | 'small' | 'normal' | 'big' | 'huge'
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

export interface Checkpoint {
  id: string
  goalId: string
  title: string
  size: CheckpointSize
  targetDate: string | null
  status: CheckpointStatus
  createdAt: string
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
  checkpoints: Checkpoint[]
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
  createdAt: string
}

export interface ActivityWorkType {
  id: string
  activityId: string
  title: string
  createdAt: string
}

export interface TimeSplitRow {
  id: string
  workTypeId: string
  title: string
  minutes: number
  isPinned: boolean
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
}

export type SaveOccurrenceListBody = Omit<OccurrenceList, 'id'>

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
  workTypes: ActivityWorkType[]
  repeatEvery: number | null
  repeatUnit: RepeatUnit
  showAsOverdue: boolean
  /** Minutes before an occurrence's start (09:00 for date-only) at which to push a reminder. */
  reminders: number[]
  /** Hidden from pickers and the Activities list; the server refuses new occurrences on it. */
  isArchived: boolean
  /** Occurrences in the last year. Only the list endpoint fills it; single-activity responses send 0. */
  recentOccurrenceCount: number
  /** Tags a new occurrence starts with (its latest occurrence's, else all). Only the list endpoint fills it. */
  defaultTagIds?: string[] | null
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
  createdAt: string
  isOverdue: boolean
  isBehind: boolean
  subtasks: OccurrenceSubtask[]
  timeSplit: TimeSplitRow[]
  tags: Tag[]
  activity: Activity
  deadlineOccurrenceId: string | null
  deadline: OccurrenceRef | null
  linkedDoneCount: number
  linkedDoneMinutes: number
  /** The occurrence's own reminders; null inherits the activity's. */
  reminders: number[] | null
  effectiveReminders: number[]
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

export interface InsightsWorkType {
  workTypeId: string
  title: string
  timeMinutes: number
}

export interface InsightsActivity {
  activityId: string
  title: string
  categoryColor: string | null
  timeMinutes: number
  count: number
  workTypes: InsightsWorkType[]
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
