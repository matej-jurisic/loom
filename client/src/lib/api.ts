import { useAuthStore } from '@/store/auth'
import { getServerUrl, isNative, getNativeRefreshToken, setNativeRefreshToken } from './server-config'
import type { AuthResponse, User, Goal, GoalStatus, GoalKind, GoalHeatmap, CalendarColorBy, UserSettings, Category, Tag, OccurrenceList, SaveOccurrenceListBody, Activity, ActivitySubtask, RepeatUnit, Occurrence, Insights, WebhookSubscription, SaveWebhookRequest } from './types'

export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

// ok: signed in again. denied: the server rejected the session, so the user must log in.
// unreachable: no answer (offline, server down, proxy error), so the session may still be good.
export type RefreshOutcome = 'ok' | 'denied' | 'unreachable'

const UNREACHABLE_MESSAGE = 'Cannot reach the server. Check your connection.'

let refreshPromise: Promise<RefreshOutcome> | null = null

export async function tryRefresh(): Promise<RefreshOutcome> {
  if (refreshPromise) return refreshPromise
  refreshPromise = (async (): Promise<RefreshOutcome> => {
    try {
      const headers: Record<string, string> = {}
      if (isNative()) {
        const stored = getNativeRefreshToken()
        if (!stored) return 'denied'
        headers['X-Refresh-Token'] = stored
      }
      const res = await fetch(getServerUrl() + '/api/auth/refresh', { method: 'POST', credentials: 'include', headers })
      if (res.status >= 500) return 'unreachable'
      if (!res.ok) return 'denied'
      const data = (await res.json()) as AuthResponse
      useAuthStore.getState().setAuth(data.accessToken, data.user)
      if (isNative() && data.refreshToken) setNativeRefreshToken(data.refreshToken)
      return 'ok'
    } catch {
      return 'unreachable'
    } finally {
      refreshPromise = null
    }
  })()
  return refreshPromise
}

export async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const token = useAuthStore.getState().accessToken
  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (!headers.has('Content-Type') && init.body) headers.set('Content-Type', 'application/json')

  let res: Response
  try {
    res = await fetch(getServerUrl() + path, { ...init, headers, credentials: 'include' })
  } catch {
    // fetch only rejects when no response arrived at all.
    throw new ApiError(0, UNREACHABLE_MESSAGE)
  }

  if (res.status === 401 && retry) {
    const outcome = await tryRefresh()
    if (outcome === 'ok') return request<T>(path, init, false)
    // An unreachable server says nothing about the session, so keep it rather than logging out.
    if (outcome === 'unreachable') throw new ApiError(0, UNREACHABLE_MESSAGE)
    if (isNative()) setNativeRefreshToken(null)
    useAuthStore.getState().clear()
    throw new ApiError(401, 'Session expired')
  }

  if (res.status === 204) return undefined as T

  const body = await res.json().catch(() => ({}))

  if (!res.ok) {
    const message = (body as { detail?: string; title?: string }).detail
      ?? (body as { title?: string }).title
      ?? res.statusText
    throw new ApiError(res.status, message)
  }

  return body as T
}

export const activitiesApi = {
  get: (id: string) => request<Activity>(`/api/activities/${id}`),

  list: (params?: { goalId?: string; tagId?: string }) => {
    const q = new URLSearchParams()
    if (params?.goalId) q.set('goalId', params.goalId)
    if (params?.tagId) q.set('tagId', params.tagId)
    return request<Activity[]>(`/api/activities${q.size ? `?${q}` : ''}`)
  },

  create: (body: { title: string; shortLabel?: string | null; categoryId?: string | null; goalIds?: string[]; tagIds?: string[]; repeatEvery?: number | null; repeatUnit?: RepeatUnit; showAsOverdue?: boolean; reminders?: number[]; subtasks?: string[]; planLeadDays?: number | null; noSessionsNeeded?: boolean }) =>
    request<Activity>('/api/activities', { method: 'POST', body: JSON.stringify(body) }),

  update: (id: string, body: { title: string; shortLabel: string | null; categoryId?: string | null; goalIds?: string[]; tagIds: string[]; repeatEvery: number | null; repeatUnit: RepeatUnit; showAsOverdue: boolean; reminders: number[]; planLeadDays: number | null; noSessionsNeeded: boolean }) =>
    request<Activity>(`/api/activities/${id}`, { method: 'PUT', body: JSON.stringify(body) }),

  setArchived: (id: string, archived: boolean) =>
    request<Activity>(`/api/activities/${id}/archived`, { method: 'PUT', body: JSON.stringify({ archived }) }),

  delete: (id: string) => request<void>(`/api/activities/${id}`, { method: 'DELETE' }),
}

export const activitySubtasksApi = {
  create: (activityId: string, body: { title: string }) =>
    request<ActivitySubtask>(`/api/activities/${activityId}/subtasks`, { method: 'POST', body: JSON.stringify(body) }),

  update: (activityId: string, id: string, body: { title: string }) =>
    request<ActivitySubtask>(`/api/activities/${activityId}/subtasks/${id}`, { method: 'PUT', body: JSON.stringify(body) }),

  delete: (activityId: string, id: string) =>
    request<void>(`/api/activities/${activityId}/subtasks/${id}`, { method: 'DELETE' }),

  // Pending occurrences missing at least one template title; apply appends the missing ones.
  applicable: (activityId: string) =>
    request<{ occurrenceCount: number }>(`/api/activities/${activityId}/subtasks/apply`),

  apply: (activityId: string) =>
    request<{ occurrenceCount: number }>(`/api/activities/${activityId}/subtasks/apply`, { method: 'POST' }),
}

export const occurrenceSubtasksApi = {
  create: (occurrenceId: string, body: { title: string; dueDate?: string | null }) =>
    request<Occurrence>(`/api/occurrences/${occurrenceId}/subtasks`, { method: 'POST', body: JSON.stringify(body) }),

  update: (occurrenceId: string, id: string, body: { title: string; dueDate: string | null; planLeadDays: number | null }) =>
    request<Occurrence>(`/api/occurrences/${occurrenceId}/subtasks/${id}`, { method: 'PUT', body: JSON.stringify(body) }),

  delete: (occurrenceId: string, id: string) =>
    request<Occurrence>(`/api/occurrences/${occurrenceId}/subtasks/${id}`, { method: 'DELETE' }),
}

// Full subtask set for occurrence updates: id set = keep existing, id null = create new.
// Existing subtasks missing from the list are deleted. Omit the field to leave subtasks untouched.
export interface SubtaskInput {
  id?: string | null
  title: string
  dueDate: string | null
  planLeadDays?: number | null
}

export interface BulkSetEdit {
  mode: 'add' | 'remove' | 'replace'
  ids: string[]
}

export const occurrencesApi = {
  list: (params?: { status?: string; startFrom?: string; endBefore?: string; floating?: boolean; goalId?: string; activityId?: string; sourceId?: string; undated?: boolean; includeArchived?: boolean }) => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    if (params?.startFrom) q.set('startFrom', params.startFrom)
    if (params?.endBefore) q.set('endBefore', params.endBefore)
    if (params?.floating) q.set('floating', 'true')
    if (params?.goalId) q.set('goalId', params.goalId)
    if (params?.activityId) q.set('activityId', params.activityId)
    if (params?.sourceId) q.set('sourceId', params.sourceId)
    if (params?.undated) q.set('undated', 'true')
    if (params?.includeArchived) q.set('includeArchived', 'true')
    return request<Occurrence[]>(`/api/occurrences${q.size ? `?${q}` : ''}`)
  },

  get: (id: string) => request<Occurrence>(`/api/occurrences/${id}`),

  create: (body: { activityId: string; title?: string | null; startAt?: string | null; endAt?: string | null; isAllDay?: boolean; isPlanned?: boolean; isNoDate?: boolean; deadlineOccurrenceId?: string | null; sourceOccurrenceId?: string | null; goalIds?: string[]; tagIds?: string[]; reminders?: number[] | null; planLeadDays?: number | null; subtasks?: SubtaskInput[] }) =>
    request<Occurrence>('/api/occurrences', { method: 'POST', body: JSON.stringify(body) }),

  patch: (id: string, body: { activityId?: string; title?: string | null; startAt?: string | null; endAt?: string | null; isAllDay?: boolean; isPlanned?: boolean; isNoDate?: boolean; isArchived?: boolean; subtasks?: SubtaskInput[]; deadlineOccurrenceId?: string | null; sourceOccurrenceId?: string | null; notes?: string | null; goalIds?: string[]; tagIds?: string[]; reminders?: number[] | null; planLeadDays?: number | null }) =>
    request<Occurrence>(`/api/occurrences/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),

  /** One change to many occurrences, all or none; an omitted field stays as it is. */
  bulkEdit: (body: { occurrenceIds: string[]; activityId?: string; goals?: BulkSetEdit; tags?: BulkSetEdit }) =>
    request<void>('/api/occurrences', { method: 'PATCH', body: JSON.stringify(body) }),

  /** With `again`, the server first adds the next repeat and returns it. */
  delete: (id: string, again = false) =>
    request<Occurrence | undefined>(`/api/occurrences/${id}${again ? '?again=true' : ''}`, { method: 'DELETE' }),

  // One list section's occurrences, top to bottom, after a drag.
  reorder: (occurrenceIds: string[]) =>
    request<void>('/api/occurrences/order', { method: 'PUT', body: JSON.stringify({ occurrenceIds }) }),

  // Wipes occurrences (and events); activities, categories and goals stay. pastOnly keeps today onward.
  clearAll: (pastOnly = false) =>
    request<void>(`/api/occurrences${pastOnly ? '?pastOnly=true' : ''}`, { method: 'DELETE' }),

  setStatus: (id: string, status: import('./types').EventStatus) =>
    request<Occurrence>(`/api/occurrences/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),

  repeat: (id: string, isPlanned: boolean) =>
    request<Occurrence>(`/api/occurrences/${id}/repeat`, { method: 'POST', body: JSON.stringify({ isPlanned }) }),

  toggleSubtask: (id: string, subtaskId: string) =>
    request<Occurrence>(`/api/occurrences/${id}/subtasks/${subtaskId}/toggle`, { method: 'POST' }),

  createEvent: (body: { title: string; categoryId?: string | null; goalIds?: string[]; startAt?: string | null; endAt?: string | null; isAllDay?: boolean; isPlanned?: boolean; isNoDate?: boolean; deadlineOccurrenceId?: string | null; sourceOccurrenceId?: string | null; tagIds?: string[]; reminders?: number[] | null; planLeadDays?: number | null; noSessionsNeeded?: boolean; subtasks?: SubtaskInput[] }) =>
    request<Occurrence>('/api/occurrences/event', { method: 'POST', body: JSON.stringify(body) }),

  // A full replace: an omitted sourceOccurrenceId clears the follow-up link.
  updateEvent: (id: string, body: { title: string; categoryId?: string | null; goalIds?: string[]; startAt?: string | null; endAt?: string | null; isAllDay?: boolean; isPlanned?: boolean; isNoDate?: boolean; subtasks?: SubtaskInput[]; deadlineOccurrenceId?: string | null; clearDeadline?: boolean; sourceOccurrenceId?: string | null; tagIds?: string[]; reminders?: number[] | null; planLeadDays?: number | null; noSessionsNeeded?: boolean }) =>
    request<Occurrence>(`/api/occurrences/${id}/event`, { method: 'PUT', body: JSON.stringify(body) }),
}

export interface GoalBody {
  title: string
  description: string | null
  notes: string | null
  kind: GoalKind
  endDate: string | null
  color: string | null
  icon: string | null
}

export const goalsApi = {
  list: (params?: { status?: string }) => {
    const q = new URLSearchParams()
    if (params?.status) q.set('status', params.status)
    return request<Goal[]>(`/api/goals${q.size ? `?${q}` : ''}`)
  },

  get: (id: string) => request<Goal>(`/api/goals/${id}`),

  create: (body: GoalBody) =>
    request<Goal>('/api/goals', { method: 'POST', body: JSON.stringify(body) }),

  // Full replace: kind, end date, colour and icon all reset when omitted.
  update: (id: string, body: GoalBody) =>
    request<Goal>(`/api/goals/${id}`, { method: 'PUT', body: JSON.stringify(body) }),

  delete: (id: string) => request<void>(`/api/goals/${id}`, { method: 'DELETE' }),

  setStatus: (id: string, status: GoalStatus) =>
    request<Goal>(`/api/goals/${id}/status`, { method: 'POST', body: JSON.stringify({ status }) }),

  // Combined heatmap across every goal-linked activity, regardless of goal status.
  heatmap: () => request<GoalHeatmap>('/api/goals/heatmap'),
}


export const notificationsApi = {
  registerDevice: (token: string) =>
    request<void>('/api/notifications/devices', { method: 'POST', body: JSON.stringify({ token }) }),

  removeDevice: (token: string) =>
    request<void>('/api/notifications/devices/remove', { method: 'POST', body: JSON.stringify({ token }) }),

  test: () => request<{ sent: number }>('/api/notifications/test', { method: 'POST' }),
}

export const webhooksApi = {
  list: () => request<WebhookSubscription[]>('/api/webhooks'),
  create: (body: SaveWebhookRequest) =>
    request<WebhookSubscription>('/api/webhooks', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: SaveWebhookRequest) =>
    request<WebhookSubscription>(`/api/webhooks/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: string) => request<void>(`/api/webhooks/${id}`, { method: 'DELETE' }),
  test: (id: string) => request<{ ok: boolean; error: string | null }>(`/api/webhooks/${id}/test`, { method: 'POST' }),
  retry: (id: string) => request<void>(`/api/webhooks/${id}/retry`, { method: 'POST' }),
}

export const settingsApi = {
  get: () => request<UserSettings>('/api/settings'),
  update: (body: { maxFocusGoals: number; dayBoundaryTime: string; timezone: string; calendarColorBy: CalendarColorBy; dailyDigestTime?: string | null; deadlineHorizonDays?: number | null }) =>
    request<UserSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(body) }),
}

export const categoriesApi = {
  list: () => request<Category[]>('/api/categories'),
  create: (body: { name: string; color: string; icon?: string | null }) =>
    request<Category>('/api/categories', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: { name: string; color: string; icon?: string | null }) =>
    request<Category>(`/api/categories/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: string) => request<void>(`/api/categories/${id}`, { method: 'DELETE' }),
}

export const tagsApi = {
  list: () => request<Tag[]>('/api/tags'),
  create: (body: { name: string }) =>
    request<Tag>('/api/tags', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: { name: string }) =>
    request<Tag>(`/api/tags/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  delete: (id: string) => request<void>(`/api/tags/${id}`, { method: 'DELETE' }),
}

export const listsApi = {
  list: () => request<OccurrenceList[]>('/api/lists'),
  create: (body: SaveOccurrenceListBody) =>
    request<OccurrenceList>('/api/lists', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: string, body: SaveOccurrenceListBody) =>
    request<OccurrenceList>(`/api/lists/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  setPinned: (id: string, pinned: boolean) =>
    request<void>(`/api/lists/${id}/pin`, { method: 'PUT', body: JSON.stringify({ pinned }) }),
  delete: (id: string) => request<void>(`/api/lists/${id}`, { method: 'DELETE' }),
  // Every list, top to bottom, after a drag.
  reorder: (listIds: string[]) =>
    request<void>('/api/lists/order', { method: 'PUT', body: JSON.stringify({ listIds }) }),
}

export const insightsApi = {
  get: (period: number = 30) => request<Insights>(`/api/insights?period=${period}`),
}

// Full data snapshot for external analysis; shape mirrors ExportDto and is not pinned in types.ts.
export const exportApi = {
  get: () => request<Record<string, unknown>>('/api/export'),
}

export const authApi = {
  register: (username: string, password: string, timezone: string) =>
    request<AuthResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ username, password, timezone }),
    }, false),

  login: (username: string, password: string) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }, false),

  refresh: () =>
    request<AuthResponse>('/api/auth/refresh', { method: 'POST' }, false),

  logout: () => {
    const headers: Record<string, string> = {}
    if (isNative()) {
      const stored = getNativeRefreshToken()
      if (stored) headers['X-Refresh-Token'] = stored
      setNativeRefreshToken(null)
    }
    return request<void>('/api/auth/logout', { method: 'POST', headers })
  },

  me: () =>
    request<User>('/api/auth/me'),
}
