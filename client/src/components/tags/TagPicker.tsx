import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Plus } from 'lucide-react'
import { tagsApi } from '@/lib/api'
import type { Tag } from '@/lib/types'
import { invalidateTags } from '@/lib/invalidate'

interface TagPickerProps {
  /** Shown as toggle chips: the tags that belong here (an activity's list, plus whatever is selected). */
  tags: Tag[]
  /** Every tag the user has. Searched by the add field; a name matching none is created. */
  allTags: Tag[]
  value: string[]
  onChange: (ids: string[]) => void
}

export function TagPicker({ tags, allTags, value, onChange }: TagPickerProps) {
  const qc = useQueryClient()
  const listId = useId()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const createMutation = useMutation({
    mutationFn: (tagName: string) => tagsApi.create({ name: tagName }),
    onSuccess: (created) => {
      invalidateTags(qc)
      onChange([...value, created.id])
      setQuery('')
    },
  })

  const shown = new Set(tags.map((t) => t.id))
  const q = query.trim().toLowerCase()
  const exact = allTags.find((t) => t.name.toLowerCase() === q)
  const matches = allTags
    .filter((t) => !shown.has(t.id) && !value.includes(t.id) && t.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name))
  // The last option creates the typed name when no tag has it yet.
  const canCreate = q.length > 0 && !exact
  const optionCount = matches.length + (canCreate ? 1 : 0)
  const activeIndex = Math.min(active, Math.max(optionCount - 1, 0))

  function toggle(id: string) {
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id])
  }

  function pick(id: string) {
    if (!value.includes(id)) onChange([...value, id])
    setQuery('')
    setActive(0)
  }

  function create() {
    const trimmed = query.trim()
    if (!trimmed || createMutation.isPending) return
    createMutation.mutate(trimmed)
  }

  function choose(index: number) {
    if (index < matches.length) pick(matches[index].id)
    else if (canCreate) create()
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive(Math.min(activeIndex + 1, optionCount - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive(Math.max(activeIndex - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (exact) pick(exact.id)
      else if (open && optionCount > 0) choose(activeIndex)
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((t) => {
            const selected = value.includes(t.id)
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={selected}
                onClick={() => toggle(t.id)}
                title={t.name}
                className={`flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  selected
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border bg-transparent text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                }`}
              >
                {selected && <Check className="h-3 w-3 shrink-0" strokeWidth={2.5} />}
                <span className="truncate">{t.name}</span>
              </button>
            )
          })}
        </div>
      )}
      <div className="flex flex-col gap-1">
        <div className="relative">
          <input
            type="text"
            role="combobox"
            aria-expanded={open && optionCount > 0}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-label="Add a tag"
            placeholder="Add tag..."
            value={query}
            maxLength={255}
            autoComplete="off"
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={handleKeyDown}
            className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          {open && optionCount > 0 && (
            <ul
              id={listId}
              role="listbox"
              className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-lg border border-border bg-card py-1 shadow-lg"
            >
              {matches.map((t, i) => (
                <li
                  key={t.id}
                  role="option"
                  aria-selected={i === activeIndex}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(t.id)}
                  onMouseEnter={() => setActive(i)}
                  className={`cursor-pointer truncate px-3 py-1.5 text-sm text-foreground ${i === activeIndex ? 'bg-muted' : ''}`}
                >
                  {t.name}
                </li>
              ))}
              {canCreate && (
                <li
                  role="option"
                  aria-selected={activeIndex === matches.length}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={create}
                  onMouseEnter={() => setActive(matches.length)}
                  className={`flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-sm text-foreground ${
                    activeIndex === matches.length ? 'bg-muted' : ''
                  }`}
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                  <span className="truncate">Create "{query.trim()}"</span>
                </li>
              )}
            </ul>
          )}
        </div>
        {createMutation.error instanceof Error && (
          <p className="text-xs text-destructive">{createMutation.error.message}</p>
        )}
      </div>
    </div>
  )
}
