import type { Occurrence } from '@/lib/types'
import type { SessionGap } from '@/lib/sessions'
import { shortDate } from '@/lib/dates'

const MAX_DOTS = 8

export function SessionMarker({ occurrence, gap, onClick }: { occurrence: Occurrence; gap: SessionGap | null; onClick: () => void }) {
  const { linkedDoneCount: done, linkedAheadCount: ahead, nextLinkedAt, lastLinkedDoneAt } = occurrence
  const total = done + ahead
  const label = total === 0
    ? 'no sessions'
    : nextLinkedAt
      ? `next ${shortDate(nextLinkedAt)}`
      : ahead > 0 ? 'no session date'
      : gap && lastLinkedDoneAt ? `last ${shortDate(lastLinkedDoneAt)}` : null
  const tone = gap === 'warn' || gap === 'urgent' ? 'font-medium text-warning' : 'text-muted-foreground'

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1 whitespace-nowrap text-xs transition-colors hover:text-foreground ${tone}`}
      title={occurrence.linkedCount === 0 ? 'Add a session' : `Sessions: ${done} done, ${ahead} ahead`}
    >
      {total === 0 && <span className="relative top-px h-2 w-2 shrink-0 rounded-full border border-current" />}
      {Array.from({ length: Math.min(total, MAX_DOTS) }, (_, i) => (
        <span
          key={i}
          className={`relative top-px h-2 w-2 shrink-0 rounded-full ${i < done ? 'bg-primary' : 'border border-dashed border-current'}`}
        />
      ))}
      {total > MAX_DOTS && <span>+{total - MAX_DOTS}</span>}
      {label}
    </button>
  )
}
