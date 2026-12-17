import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { MAX_REMINDERS, REMINDER_UNITS, parseReminder, reminderLabel, toggleReminder } from '@/lib/reminders'
import type { ReminderUnit } from '@/lib/reminders'

interface ReminderPickerProps {
  value: number[]
  onChange: (minutes: number[]) => void
}

export function ReminderPicker({ value, onChange }: ReminderPickerProps) {
  const [amount, setAmount] = useState('')
  const [unit, setUnit] = useState<ReminderUnit>('min')
  const minutes = parseReminder(amount, unit)
  const canAdd = minutes !== undefined && !value.includes(minutes) && value.length < MAX_REMINDERS
  const count = Number(amount)

  function add() {
    if (!canAdd) return
    onChange(toggleReminder(value, minutes))
    setAmount('')
  }

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((m) => (
            <span
              key={m}
              className="inline-flex items-center gap-1 rounded-full border border-primary bg-primary/10 py-1 pl-2.5 pr-1.5 text-xs font-medium text-primary"
            >
              {reminderLabel(m)}
              <button
                type="button"
                aria-label={`Remove ${reminderLabel(m)}`}
                onClick={() => onChange(toggleReminder(value, m))}
                className="rounded-full p-0.5 transition-colors hover:bg-primary/15"
              >
                <X className="h-3 w-3" strokeWidth={2.5} />
              </button>
            </span>
          ))}
        </div>
      )}
      {value.length < MAX_REMINDERS && (
        <div className="flex items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            aria-label="Reminder amount"
            placeholder="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add() }
            }}
            className={`h-10 w-20 rounded-lg border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring ${amount.trim() && minutes === undefined ? 'border-destructive' : 'border-input'}`}
          />
          <select
            aria-label="Reminder unit"
            value={unit}
            onChange={(e) => setUnit(e.target.value as ReminderUnit)}
            className="h-10 rounded-lg border border-input bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {REMINDER_UNITS.map((u) => (
              <option key={u.unit} value={u.unit}>{count === 1 ? u.one : u.many}</option>
            ))}
          </select>
          <span className="text-sm text-muted-foreground">before</span>
          <button
            type="button"
            aria-label="Add reminder"
            disabled={!canAdd}
            onClick={add}
            className="ml-auto inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary disabled:pointer-events-none disabled:opacity-40"
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
          </button>
        </div>
      )}
    </div>
  )
}
