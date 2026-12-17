import { useEffect, useState } from 'react'

/**
 * A title that reads as plain text and edits in place: tap to type, Enter or leaving the field
 * saves, Escape reverts. An empty or unchanged title is never committed. Wraps like text.
 */
export function InlineTitleInput({ value, onCommit, ariaLabel, struck = false, className = '' }: {
  value: string
  onCommit: (title: string) => void
  ariaLabel: string
  struck?: boolean
  className?: string
}) {
  const [draft, setDraft] = useState(value)
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setDraft(value) }, [value, focused])

  function commit() {
    setFocused(false)
    const t = draft.trim()
    if (!t || t === value) setDraft(value)
    else onCommit(t)
  }

  return (
    <textarea
      rows={1}
      value={draft}
      maxLength={255}
      aria-label={ariaLabel}
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value.replace(/\n/g, ''))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() }
        else if (e.key === 'Escape') { e.stopPropagation(); setDraft(value); setFocused(false); e.currentTarget.blur() }
      }}
      className={`-mx-1 min-w-0 flex-1 resize-none rounded-md bg-transparent px-1 py-0.5 text-sm [field-sizing:content] focus:bg-background focus:outline-none focus:ring-2 focus:ring-ring ${
        struck && !focused ? 'text-muted-foreground line-through' : 'text-foreground'
      } ${className}`}
    />
  )
}
