import type { Goal, GoalStatus } from './types'

// Page sections in order: goals by tier, then open tracks, then everything closed.
export type Section = 'focus' | 'active' | 'bench' | 'tracks' | 'closed'
export const SECTION_ORDER: Section[] = ['focus', 'active', 'bench', 'tracks', 'closed']

export function sectionOf(g: Goal): Section {
  if (g.status === 'closed') return 'closed'
  return g.kind === 'track' ? 'tracks' : g.status
}

export type Tier = 'focus' | 'active' | 'bench'
export const TIER_META: Record<Tier, { label: string; dot: string; varName: string }> = {
  focus: { label: 'Focus', dot: 'bg-goal-focus', varName: 'var(--color-goal-focus)' },
  active: { label: 'Active', dot: 'bg-goal-active', varName: 'var(--color-goal-active)' },
  bench: { label: 'Bench', dot: 'bg-goal-bench', varName: 'var(--color-goal-bench)' },
}

/** A track has no tier, so it draws in its own colour; a goal keeps its tier colour. */
export function goalColor(g: Goal): string {
  if (g.kind === 'track') return g.color ?? TIER_META.active.varName
  return TIER_META[(g.status === 'closed' ? 'bench' : g.status) as Tier].varName
}

export const STATUS_TRANSITIONS: Record<GoalStatus, { label: string; value: GoalStatus }[]> = {
  focus: [{ label: 'Move to Active', value: 'active' }, { label: 'Move to Bench', value: 'bench' }, { label: 'Close', value: 'closed' }],
  active: [{ label: 'Move to Focus', value: 'focus' }, { label: 'Move to Bench', value: 'bench' }, { label: 'Close', value: 'closed' }],
  bench: [{ label: 'Move to Active', value: 'active' }, { label: 'Move to Focus', value: 'focus' }, { label: 'Close', value: 'closed' }],
  closed: [{ label: 'Reopen', value: 'active' }],
}

// A track is only active or closed.
export const TRACK_TRANSITIONS: typeof STATUS_TRANSITIONS = {
  ...STATUS_TRANSITIONS,
  active: [{ label: 'Close', value: 'closed' }],
}

export const STALE_DAYS = 14

export function recencyLabel(days: number | null): string {
  if (days === null) return 'no activity yet'
  if (days === 0) return 'active today'
  if (days === 1) return 'active yesterday'
  if (days < 7) return `active ${days}d ago`
  if (days < 30) return `${Math.floor(days / 7)}w since last`
  return `${Math.floor(days / 30)}mo since last`
}

export function pickableGoals<T extends { id: string; status: string }>(goals: T[], linkedIds: string[]): T[] {
  return goals.filter((g) => g.status !== 'closed' || linkedIds.includes(g.id))
}

/** The end-date note on a goal card, from the server's `daysUntilEnd`. */
export function endLabel(daysUntilEnd: number | null): string | null {
  if (daysUntilEnd === null) return null
  if (daysUntilEnd < 0) return 'ended'
  if (daysUntilEnd === 0) return 'ends today'
  if (daysUntilEnd === 1) return 'ends tomorrow'
  return `ends in ${daysUntilEnd} days`
}

export function isStale(days: number | null): boolean {
  return days !== null && days >= STALE_DAYS
}

/** Tracks never reach focus, so they are never stale; nor is a goal past its end date. */
export function isStaleGoal(g: Goal): boolean {
  const ended = g.daysUntilEnd !== null && g.daysUntilEnd < 0
  return g.status === 'focus' && !ended && isStale(g.daysSinceLastOccurrence)
}
