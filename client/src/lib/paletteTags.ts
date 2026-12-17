import type { Activity } from '@/lib/types'

/**
 * The tag sets an armed palette chip cycles through: what a new occurrence would start with
 * (its latest occurrence's tags), then each of the activity's tags alone, then none. Duplicates
 * drop out, so an untagged activity has a single variant.
 */
export function paletteTagVariants(activity: Pick<Activity, 'tags' | 'defaultTagIds'>): string[][] {
  const known = new Set(activity.tags.map((t) => t.id))
  const variants: string[][] = [
    (activity.defaultTagIds ?? activity.tags.map((t) => t.id)).filter((id) => known.has(id)),
    ...activity.tags.map((t) => [t.id]),
    [],
  ]
  const seen = new Set<string>()
  return variants.filter((v) => {
    const key = [...v].sort().join(',')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
