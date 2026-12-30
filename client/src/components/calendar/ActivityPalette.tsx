import type { Activity } from '@/lib/types'
import { colorFor } from '@/lib/calendarLayout'
import type { PaletteVariant } from '@/lib/paletteTags'
import { useCalendarColorBy } from '@/lib/useCalendarColorBy'

interface ActivityPaletteProps {
  /** Already in palette order (most occurrences in the last year first). */
  activities: Activity[]
  armedId: string | null
  /** The armed chip's goals and tags, shown after its title. */
  armedVariant: PaletteVariant | null
  onTap: (activity: Activity) => void
}

/**
 * A strip of activity chips. Tapping one arms it: while armed, a click or drawn span on the grid
 * saves an occurrence of it straight away instead of opening the create dialog. Tapping the armed
 * chip steps through its goal and tag variants, then disarms.
 */
export function ActivityPalette({ activities, armedId, armedVariant, onTap }: ActivityPaletteProps) {
  const colorBy = useCalendarColorBy()
  return (
    <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border px-4 py-2 md:px-6">
      {activities.map((a) => {
        const armed = a.id === armedId
        const variant = armed ? armedVariant : null
        const color = colorFor(variant?.goals ?? a.goals, a.category, colorBy) ?? 'var(--muted-foreground)'
        const names = variant
          ? [...variant.goals.map((g) => g.title), ...a.tags.filter((t) => variant.tagIds.includes(t.id)).map((t) => t.name)].join(', ')
          : ''
        return (
          <button
            key={a.id}
            type="button"
            onClick={() => onTap(a)}
            aria-pressed={armed}
            className={`flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors ${
              armed
                ? 'max-w-[240px] border-transparent text-foreground'
                : 'max-w-[160px] border-border text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
            style={armed ? { backgroundColor: `color-mix(in srgb, ${color} 22%, transparent)`, boxShadow: `inset 0 0 0 1.5px ${color}` } : undefined}
          >
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
            <span className="truncate">{a.title}</span>
            {names && <span className="min-w-0 truncate font-normal text-muted-foreground">· {names}</span>}
          </button>
        )
      })}
    </div>
  )
}
