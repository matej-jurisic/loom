import type { QueryClient } from '@tanstack/react-query'

export function invalidateOccurrences(qc: QueryClient, opts?: { split?: boolean }) {
  qc.invalidateQueries({ queryKey: ['events'] })
  if (opts?.split) qc.invalidateQueries({ queryKey: ['insights'] })
}

/** An occurrence write that can change its goals: goal figures and each activity's used goals follow. */
export function invalidateOccurrenceGoals(qc: QueryClient) {
  invalidateActivities(qc)
  qc.invalidateQueries({ queryKey: ['goals'] })
}

export function invalidateActivities(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ['activities'] })
  qc.invalidateQueries({ queryKey: ['events'] })
}

export function invalidateGoals(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ['goals'] })
  qc.invalidateQueries({ queryKey: ['events'] })
}

export function invalidateTags(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ['tags'] })
  invalidateActivities(qc)
}

export function invalidateLists(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ['lists'] })
}

export function invalidateWebhooks(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ['webhooks'] })
}

export function invalidateAll(qc: QueryClient) {
  invalidateActivities(qc)
  qc.invalidateQueries({ queryKey: ['insights'] })
  qc.invalidateQueries({ queryKey: ['goals'] })
  qc.invalidateQueries({ queryKey: ['tags'] })
  invalidateLists(qc)
}
