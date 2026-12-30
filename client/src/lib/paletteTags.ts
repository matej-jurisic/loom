import type { Activity, GoalSummary } from '@/lib/types'

export interface PaletteVariant {
  goals: GoalSummary[]
  tagIds: string[]
}

const key = (ids: string[]) => [...ids].sort().join(',')

function distinct<T>(items: T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>()
  return items.filter((item) => {
    const k = keyOf(item)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

const variantKey = (v: PaletteVariant) => `${key(v.goals.map((g) => g.id))}|${key(v.tagIds)}`

/** The variant after `current`, or null past the last. Found by content: a refetch can reorder the list under an armed chip. */
export function nextVariant(variants: PaletteVariant[], current: PaletteVariant): PaletteVariant | null {
  const at = variants.findIndex((v) => variantKey(v) === variantKey(current))
  return variants[at + 1] ?? null
}

/** The activity's own goals first, then each open set its occurrences carry, latest first; none only when it has no goals of its own. */
function goalSets(activity: Pick<Activity, 'goals' | 'usedGoalSets'>): GoalSummary[][] {
  const own = activity.goals.length > 0
  const sets = [...(own ? [activity.goals] : []), ...(activity.usedGoalSets ?? []), ...(own ? [] : [[]])]
  return distinct(sets, (s) => key(s.map((g) => g.id)))
}

/** What a new occurrence would start with (its latest occurrence's tags), then each of the activity's tags alone, then none. */
function tagSets(activity: Pick<Activity, 'tags' | 'defaultTagIds'>): string[][] {
  const known = new Set(activity.tags.map((t) => t.id))
  return distinct([
    (activity.defaultTagIds ?? activity.tags.map((t) => t.id)).filter((id) => known.has(id)),
    ...activity.tags.map((t) => [t.id]),
    [],
  ], key)
}

/** The goal and tag combinations an armed palette chip steps through: every tag set of one goal set, then the next. */
export function paletteVariants(activity: Pick<Activity, 'goals' | 'usedGoalSets' | 'tags' | 'defaultTagIds'>): PaletteVariant[] {
  const tags = tagSets(activity)
  return goalSets(activity).flatMap((goals) => tags.map((tagIds) => ({ goals, tagIds })))
}
