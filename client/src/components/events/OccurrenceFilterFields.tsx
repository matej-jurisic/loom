import { useQuery } from '@tanstack/react-query'
import { ArrowUpDown, CalendarClock, CircleCheck, Hash, Layers, ListTodo, Shapes, Target } from 'lucide-react'
import { activitiesApi, categoriesApi, goalsApi, occurrencesApi, tagsApi } from '@/lib/api'
import { shortDate } from '@/lib/dates'
import {
  GROUP_OPTIONS,
  MAX_SORT_LEVELS,
  NONE_FILTER,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  deadlineTargets,
  type OccurrenceGroupBy,
  type OccurrenceSort,
  type OccurrenceView,
  type StatusFilter,
} from '@/lib/occurrenceView'
import { Select } from '@/components/ui/Select'

interface OccurrenceFilterFieldsProps {
  value: Omit<OccurrenceView, 'search'>
  onChange: (patch: Partial<OccurrenceView>) => void
}

/** The filter, grouping and sort selects, shared by the Occurrences page and the list modal. */
export function OccurrenceFilterFields({ value, onChange }: OccurrenceFilterFieldsProps) {
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: categoriesApi.list })
  const { data: tags = [] } = useQuery({ queryKey: ['tags'], queryFn: tagsApi.list })
  const { data: goals = [] } = useQuery({ queryKey: ['goals'], queryFn: () => goalsApi.list() })
  const { data: activities = [] } = useQuery({
    queryKey: ['activities', 'filter'],
    queryFn: () => activitiesApi.list(),
    enabled: value.activity !== undefined,
  })
  const { data: occurrences = [] } = useQuery({ queryKey: ['events', 'all'], queryFn: () => occurrencesApi.list() })

  // Every level but the first can be cleared, which also clears the levels after it. A level shows
  // once the one before it is set.
  const levels = Math.min(value.sort.length + 1, MAX_SORT_LEVELS)
  function setLevel(i: number, key: string) {
    onChange({ sort: key ? [...value.sort.slice(0, i), key as OccurrenceSort, ...value.sort.slice(i + 1)] : value.sort.slice(0, i) })
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Select
          icon={<CircleCheck className="h-4 w-4" strokeWidth={2} />}
          value={value.status}
          onChange={(v) => onChange({ status: v as StatusFilter })}
          options={STATUS_OPTIONS}
        />
        <Select
          icon={<Shapes className="h-4 w-4" strokeWidth={2} />}
          value={value.category ?? ''}
          onChange={(v) => onChange({ category: v || null })}
          options={[
            { value: '', label: 'Any category' },
            { value: NONE_FILTER, label: 'No category' },
            ...categories.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
        <Select
          icon={<Hash className="h-4 w-4" strokeWidth={2} />}
          value={value.tag ?? ''}
          onChange={(v) => onChange({ tag: v || null })}
          options={[
            { value: '', label: 'Any tag' },
            { value: NONE_FILTER, label: 'No tag' },
            ...tags.map((t) => ({ value: t.id, label: t.name })),
          ]}
        />
        <Select
          icon={<Target className="h-4 w-4" strokeWidth={2} />}
          value={value.goal ?? ''}
          onChange={(v) => onChange({ goal: v || null })}
          options={[
            { value: '', label: 'Any goal' },
            { value: NONE_FILTER, label: 'No goal' },
            ...goals.map((g) => ({ value: g.id, label: g.title })),
          ]}
        />
        {value.activity !== undefined && (
          <Select
            icon={<ListTodo className="h-4 w-4" strokeWidth={2} />}
            value={value.activity ?? ''}
            onChange={(v) => onChange({ activity: v || null })}
            options={[
              { value: '', label: 'Any activity' },
              ...activities.map((a) => ({ value: a.id, label: a.title })),
            ]}
          />
        )}
        <Select
          icon={<CalendarClock className="h-4 w-4" strokeWidth={2} />}
          value={value.deadline ?? ''}
          onChange={(v) => onChange({ deadline: v || null })}
          options={[
            { value: '', label: 'Any deadline' },
            { value: NONE_FILTER, label: 'No deadline' },
            ...deadlineTargets(occurrences, value.deadline).map((o) => {
              const iso = o.startAt ?? o.endAt
              return { value: o.id, label: o.effectiveTitle, sublabel: iso ? shortDate(iso) : undefined }
            }),
          ]}
        />
        <Select
          icon={<Layers className="h-4 w-4" strokeWidth={2} />}
          value={value.group}
          onChange={(v) => onChange({ group: v as OccurrenceGroupBy })}
          options={GROUP_OPTIONS.map((g) => ({ value: g.value, label: `Group: ${g.label}` }))}
        />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {Array.from({ length: levels }, (_, i) => (
          <Select
            key={i}
            icon={<ArrowUpDown className="h-4 w-4" strokeWidth={2} />}
            value={value.sort[i] ?? ''}
            onChange={(v) => setLevel(i, v)}
            options={[
              ...(i > 0 ? [{ value: '', label: 'Then: none' }] : []),
              ...SORT_OPTIONS.filter((s) => s.value === value.sort[i] || !value.sort.includes(s.value)).map((s) => ({
                value: s.value,
                label: `${i === 0 ? 'Sort' : 'Then'}: ${s.label}`,
              })),
            ]}
          />
        ))}
      </div>
    </div>
  )
}
