import { useNavigate } from 'react-router-dom'
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2, History, ChevronDown, ListChecks, ListTodo, Layers } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { goalsApi, settingsApi, ApiError } from '@/lib/api'
import { recencyLabel, isStale, endLabel } from '@/lib/goals'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { toastError } from '@/store/toasts'
import type { Goal, GoalStatus } from '@/lib/types'
import { OccurrenceHeatmap } from '@/components/events/OccurrenceHeatmap'
import { GoalModal } from '@/components/goals/GoalModal'
import { GoalActivitiesModal } from '@/components/goals/GoalActivitiesModal'
import { GoalHistoryModal } from '@/components/goals/GoalHistoryModal'
import { GoalTile } from '@/components/goals/GoalIcon'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/ActionMenu'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { invalidateGoals } from '@/lib/invalidate'

// ── helpers ────────────────────────────────────────────────────────────────

// Page sections in order: goals by tier, then open tracks, then everything closed.
type Section = 'focus' | 'active' | 'bench' | 'tracks' | 'closed'
const SECTION_ORDER: Section[] = ['focus', 'active', 'bench', 'tracks', 'closed']

function sectionOf(g: Goal): Section {
  if (g.status === 'closed') return 'closed'
  return g.kind === 'track' ? 'tracks' : g.status
}

type Tier = 'focus' | 'active' | 'bench'
const TIER_META: Record<Tier, { label: string; dot: string; varName: string }> = {
  focus: { label: 'Focus', dot: 'bg-goal-focus', varName: 'var(--color-goal-focus)' },
  active: { label: 'Active', dot: 'bg-goal-active', varName: 'var(--color-goal-active)' },
  bench: { label: 'Bench', dot: 'bg-goal-bench', varName: 'var(--color-goal-bench)' },
}

/** A track has no tier, so it draws in its own colour; a goal keeps its tier colour. */
function goalColor(g: Goal): string {
  if (g.kind === 'track') return g.color ?? TIER_META.active.varName
  return TIER_META[(g.status === 'closed' ? 'bench' : g.status) as Tier].varName
}


const STATUS_TRANSITIONS: Record<GoalStatus, { label: string; value: GoalStatus }[]> = {
  focus: [{ label: 'Move to Active', value: 'active' }, { label: 'Move to Bench', value: 'bench' }, { label: 'Close', value: 'closed' }],
  active: [{ label: 'Move to Focus', value: 'focus' }, { label: 'Move to Bench', value: 'bench' }, { label: 'Close', value: 'closed' }],
  bench: [{ label: 'Move to Active', value: 'active' }, { label: 'Move to Focus', value: 'focus' }, { label: 'Close', value: 'closed' }],
  closed: [{ label: 'Reopen', value: 'active' }],
}

// A track is only active or closed.
const TRACK_TRANSITIONS: typeof STATUS_TRANSITIONS = {
  ...STATUS_TRANSITIONS,
  active: [{ label: 'Close', value: 'closed' }],
}

// ── Goal card ──────────────────────────────────────────────────────────────

interface GoalCardProps {
  goal: Goal
  onHistory: (g: Goal) => void
  onEdit: (g: Goal) => void
  wideHeatmap: boolean
  onActivities: (g: Goal) => void
}

function GoalCard({ goal, onHistory, onEdit, wideHeatmap, onActivities }: GoalCardProps) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [statusError, setStatusError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const tierColor = goalColor(goal)
  const transitions = (goal.kind === 'track' ? TRACK_TRANSITIONS : STATUS_TRANSITIONS)[goal.status]
  const ends = endLabel(goal.daysUntilEnd)
  const hasTile = !!goal.icon || !!goal.color
  const ended = goal.daysUntilEnd !== null && goal.daysUntilEnd < 0
  const isClosed = goal.status === 'closed'
  // Focus goals always show their body; others collapse, but only if there is something to reveal.
  const hasBody = !!goal.description || !!goal.notes || (!isClosed && !!goal.heatmap)
  const collapsible = goal.status !== 'focus' && hasBody
  const [expanded, setExpanded] = useState(false)
  const showBody = !collapsible || expanded
  // Tracks never reach focus, so they are never stale; nor is a goal past its end date.
  const stale = goal.status === 'focus' && !ended && isStale(goal.daysSinceLastOccurrence)

  const deleteMutation = useMutation({
    mutationFn: () => goalsApi.delete(goal.id),
    onSuccess: () => {
      setConfirmDelete(false)
      invalidateGoals(qc)
    },
    onError: (err) => toastError(err, 'Could not delete the goal.'),
  })

  const statusMutation = useMutation({
    mutationFn: (status: GoalStatus) => goalsApi.setStatus(goal.id, status),
    onSuccess: () => {
      setStatusError('')
      invalidateGoals(qc)
    },
    onError: (err) => setStatusError(err instanceof ApiError ? err.message : 'Something went wrong.'),
  })

  return (
    <div className={`rounded-xl border border-border p-4 transition-opacity ${isClosed ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-3">
        {hasTile ? (
          <GoalTile icon={goal.icon} color={goal.color} />
        ) : (
          <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: tierColor }} />
        )}

        <button onClick={() => onHistory(goal)} className="min-w-0 flex-1 self-center text-left">
          <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <span className="min-w-0">{goal.title}</span>
          </span>
          {showBody && goal.description && <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{goal.description}</span>}
          {(goal.daysSinceLastOccurrence !== null || (ends && !isClosed)) && (
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
              {goal.daysSinceLastOccurrence !== null && (
                <span className={stale ? 'font-medium text-foreground' : ''}>{recencyLabel(goal.daysSinceLastOccurrence)}</span>
              )}
              {ends && !isClosed && <span className={ended ? 'font-medium text-foreground' : ''}>{ends}</span>}
            </span>
          )}
        </button>

        {collapsible && (
          <button
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-label={expanded ? 'Collapse goal' : 'Expand goal'}
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </button>
        )}

        <ActionMenu
          disabled={statusMutation.isPending}
          triggerClassName="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50"
          iconClassName="h-3.5 w-3.5"
          items={[
            { icon: Layers, label: 'View activities', onClick: () => navigate(`/activities?goal=${goal.id}`) },
            { icon: ListTodo, label: 'View occurrences', onClick: () => navigate(`/occurrences/all?goal=${goal.id}`) },
            { icon: History, label: 'History', onClick: () => onHistory(goal) },
            { icon: ListChecks, label: 'Activities', onClick: () => onActivities(goal) },
            { icon: Pencil, label: 'Edit', onClick: () => onEdit(goal) },
            ...(transitions.length > 0 ? ['separator' as const] : []),
            ...transitions.map((t): ActionMenuEntry => ({ label: t.label, onClick: () => statusMutation.mutate(t.value) })),
            'separator',
            { icon: Trash2, label: 'Delete', onClick: () => setConfirmDelete(true), destructive: true },
          ]}
        />
      </div>

      {showBody && goal.notes && (
        <p className="mt-3 line-clamp-4 whitespace-pre-wrap text-xs text-muted-foreground">{goal.notes}</p>
      )}
      {showBody && !isClosed && goal.heatmap && (
        <div className="mt-3">
          <OccurrenceHeatmap heatmap={goal.heatmap} color={tierColor} weeks={wideHeatmap ? 37 : 15} showWeekdays />
        </div>
      )}

      {statusError && <p className="mt-2 text-xs text-destructive">{statusError}</p>}

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
        title="Delete goal?"
        message={`"${goal.title}" will be permanently deleted. Linked activities and occurrences will be kept without a goal.`}
      />
    </div>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────

export function GoalsPage() {
  const [historyFor, setHistoryFor] = useState<Goal | null>(null)
  const [goalModal, setGoalModal] = useState<{ open: boolean; goal?: Goal }>({ open: false })

  const { data: goals = [], isLoading } = useQuery({ queryKey: ['goals'], queryFn: () => goalsApi.list() })
  const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: settingsApi.get })
  const [activitiesFor, setActivitiesFor] = useState<Goal | null>(null)
  const wideHeatmap = useMediaQuery('(min-width: 40rem)')

  const grouped = SECTION_ORDER.reduce<Record<Section, Goal[]>>(
    (acc, s) => { acc[s] = goals.filter((g) => sectionOf(g) === s); return acc },
    { focus: [], active: [], bench: [], tracks: [], closed: [] },
  )

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <PageHeader
        title="Goals"
        action={
          <button onClick={() => setGoalModal({ open: true })} className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted transition-colors">
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-6">
        <div className="mx-auto max-w-2xl">
          {isLoading ? (
            <div className="flex justify-center py-16">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
            </div>
          ) : goals.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" />
                  <path d="M12 3v2M12 19v2M3 12h2M19 12h2" />
                </svg>
              </div>
              <p className="text-sm font-medium text-foreground">No goals yet</p>
              <button onClick={() => setGoalModal({ open: true })} className="flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors">
                <Plus className="h-3.5 w-3.5" strokeWidth={2} /> New Goal
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              {SECTION_ORDER.map((status) => {
                const list = grouped[status]
                if (list.length === 0) return null
                const tier = status === 'focus' || status === 'active' || status === 'bench' ? status : null
                return (
                  <section key={status}>
                    <div className="mb-2.5 flex items-center gap-2 px-1">
                      {tier && <span className={`h-1.5 w-1.5 rounded-full ${TIER_META[tier].dot}`} />}
                      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        {tier ? `${TIER_META[tier].label} Goals` : status === 'tracks' ? 'Tracks' : 'Closed'}
                      </h2>
                      <span className="rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">
                        {status === 'focus' && settings ? `${list.length}/${settings.maxFocusGoals}` : list.length}
                      </span>
                    </div>
                    <div className="flex flex-col gap-3">
                      {list.map((g) => (
                        <GoalCard
                          key={g.id}
                          goal={g}
                          wideHeatmap={wideHeatmap}
                          onActivities={setActivitiesFor}
                          onHistory={setHistoryFor}
                          onEdit={(g) => setGoalModal({ open: true, goal: g })}
                        />
                      ))}
                    </div>
                  </section>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <GoalModal open={goalModal.open} onClose={() => setGoalModal({ open: false })} goal={goalModal.goal} />
      <GoalHistoryModal
        open={historyFor !== null}
        goal={historyFor}
        color={historyFor ? goalColor(historyFor) : undefined}
        onClose={() => setHistoryFor(null)}
      />
      <GoalActivitiesModal goal={activitiesFor} onClose={() => setActivitiesFor(null)} />
    </div>
  )
}
