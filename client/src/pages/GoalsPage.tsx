import { useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, Pencil, History, ChevronDown, ListChecks } from 'lucide-react'
import { PageHeader } from '@/components/layout/PageHeader'
import { goalsApi, settingsApi } from '@/lib/api'
import { SECTION_ORDER, TIER_META, endLabel, goalColor, isStaleGoal, recencyLabel, sectionOf, type Section } from '@/lib/goals'
import { WIDE_QUERY, useMediaQuery } from '@/lib/useMediaQuery'
import type { Goal } from '@/lib/types'
import { OccurrenceHeatmap } from '@/components/events/OccurrenceHeatmap'
import { GoalModal } from '@/components/goals/GoalModal'
import { GoalActivitiesModal } from '@/components/goals/GoalActivitiesModal'
import { GoalHistoryModal } from '@/components/goals/GoalHistoryModal'
import { GoalTile } from '@/components/goals/GoalIcon'
import { ActionMenu } from '@/components/ui/ActionMenu'
import { GoalDetail } from '@/components/goals/GoalDetail'
import { useGoalActions } from '@/components/goals/useGoalActions'

// ── Goal card ──────────────────────────────────────────────────────────────

interface GoalCardProps {
  goal: Goal
  onHistory: (g: Goal) => void
  onEdit: (g: Goal) => void
  wideHeatmap: boolean
  onActivities: (g: Goal) => void
}

function GoalCard({ goal, onHistory, onEdit, wideHeatmap, onActivities }: GoalCardProps) {
  const { menuItems, isPending, statusError, dialog } = useGoalActions(goal, [
    { icon: History, label: 'History', onClick: () => onHistory(goal) },
    { icon: ListChecks, label: 'Activities', onClick: () => onActivities(goal) },
    { icon: Pencil, label: 'Edit', onClick: () => onEdit(goal) },
  ])
  const tierColor = goalColor(goal)
  const ends = endLabel(goal.daysUntilEnd)
  const hasTile = !!goal.icon || !!goal.color
  const ended = goal.daysUntilEnd !== null && goal.daysUntilEnd < 0
  const isClosed = goal.status === 'closed'
  // Focus goals always show their body; others collapse, but only if there is something to reveal.
  const hasBody = !!goal.description || !!goal.notes || (!isClosed && !!goal.heatmap)
  const collapsible = goal.status !== 'focus' && hasBody
  const [expanded, setExpanded] = useState(false)
  const showBody = !collapsible || expanded
  const stale = isStaleGoal(goal)

  return (
    <div className={`rounded-xl border border-border p-4 transition-opacity ${isClosed ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-3">
        {hasTile ? (
          <GoalTile icon={goal.icon} color={goal.color} />
        ) : (
          <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: tierColor }} />
        )}

        <button onClick={() => onHistory(goal)} className="min-w-0 flex-1 self-center text-left">
          <span className="block text-sm font-semibold text-foreground">{goal.title}</span>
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
          disabled={isPending}
          triggerClassName="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors disabled:opacity-50"
          iconClassName="h-3.5 w-3.5"
          items={menuItems}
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

      {dialog}
    </div>
  )
}

/** A goal in the wide page's list. */
function GoalListItem({ goal, active, onSelect }: { goal: Goal; active: boolean; onSelect: () => void }) {
  const ends = goal.status === 'closed' ? null : endLabel(goal.daysUntilEnd)
  const note = [goal.daysSinceLastOccurrence === null ? null : recencyLabel(goal.daysSinceLastOccurrence), ends].filter(Boolean).join(' · ')
  return (
    <button
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors ${active ? 'bg-muted' : 'hover:bg-muted/60'}`}
    >
      {goal.icon || goal.color ? (
        <GoalTile icon={goal.icon} color={goal.color} />
      ) : (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: goalColor(goal) }} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-sm ${goal.status === 'closed' ? 'text-muted-foreground' : 'text-foreground'}`}>{goal.title}</span>
        {note && <span className={`block truncate text-[11px] ${isStaleGoal(goal) ? 'font-medium text-foreground' : 'text-muted-foreground'}`}>{note}</span>}
      </span>
    </button>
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
  const isWide = useMediaQuery(WIDE_QUERY)
  const [params, setParams] = useSearchParams()
  const [closedOpen, setClosedOpen] = useState(false)

  const grouped = SECTION_ORDER.reduce<Record<Section, Goal[]>>(
    (acc, s) => { acc[s] = goals.filter((g) => sectionOf(g) === s); return acc },
    { focus: [], active: [], bench: [], tracks: [], closed: [] },
  )

  // From xl every goal is in a list on the left and the picked one is open beside it.
  const columns = isWide && goals.length > 0
  const ordered = SECTION_ORDER.flatMap((s) => grouped[s])
  const selected = ordered.find((g) => g.id === params.get('goal')) ?? ordered[0]

  function sectionHeading(status: Section) {
    const tier = status === 'focus' || status === 'active' || status === 'bench' ? status : null
    const count = grouped[status].length
    return (
      <>
        {tier && <span className={`h-1.5 w-1.5 rounded-full ${TIER_META[tier].dot}`} />}
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {tier ? `${TIER_META[tier].label} Goals` : status === 'tracks' ? 'Tracks' : 'Closed'}
        </h2>
        <span className="rounded-full bg-muted px-1.5 text-[11px] font-medium text-muted-foreground">
          {status === 'focus' && settings ? `${count}/${settings.maxFocusGoals}` : count}
        </span>
      </>
    )
  }

  function renderSection(status: Section) {
    const list = grouped[status]
    if (list.length === 0) return null
    return (
      <section key={status}>
        <div className="mb-2.5 flex items-center gap-2 px-1">{sectionHeading(status)}</div>
        <div className="flex flex-col gap-3">
          {list.map((g) => (
            <GoalCard
              key={g.id}
              goal={g}
              wideHeatmap={wideHeatmap}
              onActivities={setActivitiesFor}
              onHistory={setHistoryFor}
              onEdit={openEdit}
            />
          ))}
        </div>
      </section>
    )
  }

  function renderListSection(status: Section) {
    const list = grouped[status]
    if (list.length === 0) return null
    const collapsible = status === 'closed' && selected.status !== 'closed'
    return (
      <section key={status} className="px-3 py-4">
        {collapsible ? (
          <button onClick={() => setClosedOpen((v) => !v)} aria-expanded={closedOpen} className="flex w-full items-center gap-2 px-2">
            {sectionHeading(status)}
            <ChevronDown className={`ml-auto h-3.5 w-3.5 text-muted-foreground transition-transform ${closedOpen ? 'rotate-180' : ''}`} />
          </button>
        ) : (
          <div className="flex items-center gap-2 px-2">{sectionHeading(status)}</div>
        )}
        {(!collapsible || closedOpen) && (
          <ul className="mt-1.5 flex flex-col gap-0.5">
            {list.map((g) => (
              <li key={g.id}>
                <GoalListItem goal={g} active={g.id === selected.id} onSelect={() => setParams({ goal: g.id }, { replace: true })} />
              </li>
            ))}
          </ul>
        )}
      </section>
    )
  }

  function openEdit(goal: Goal) {
    setGoalModal({ open: true, goal })
  }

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

      {columns ? (
        <div className="grid min-h-0 flex-1 grid-cols-[270px_minmax(0,1fr)_320px] divide-x divide-border 2xl:grid-cols-[340px_minmax(0,1fr)_400px]">
          <div className="scroll-slim [scrollbar-gutter:auto]! divide-y divide-border overflow-y-auto">{SECTION_ORDER.map(renderListSection)}</div>
          <GoalDetail key={selected.id} goal={selected} onEdit={openEdit} />
        </div>
      ) : (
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
              <div className="flex flex-col gap-6">{SECTION_ORDER.map(renderSection)}</div>
            )}
          </div>
        </div>
      )}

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
