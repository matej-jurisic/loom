/** Mirrors ReminderMath.MaxReminders on the server. */
export const MAX_REMINDERS = 5

/** Mirrors ReminderMath.MaxOffsetMinutes: 365 days. */
export const MAX_REMINDER_MINUTES = 365 * 1440

export type ReminderUnit = 'min' | 'hour' | 'day' | 'week'

export const REMINDER_UNITS: { unit: ReminderUnit; minutes: number; one: string; many: string }[] = [
  { unit: 'min', minutes: 1, one: 'min', many: 'min' },
  { unit: 'hour', minutes: 60, one: 'hour', many: 'hours' },
  { unit: 'day', minutes: 1440, one: 'day', many: 'days' },
  { unit: 'week', minutes: 10080, one: 'week', many: 'weeks' },
]

/** Minutes before the occurrence, or undefined when the amount is not a whole number in range. */
export function parseReminder(amount: string, unit: ReminderUnit): number | undefined {
  const text = amount.trim()
  if (!/^\d+$/.test(text)) return undefined
  const minutes = Number(text) * REMINDER_UNITS.find((u) => u.unit === unit)!.minutes
  return minutes <= MAX_REMINDER_MINUTES ? minutes : undefined
}

export function reminderLabel(minutes: number): string {
  if (minutes === 0) return 'On time'
  if (minutes % 10080 === 0) return minutes === 10080 ? '1 week' : `${minutes / 10080} weeks`
  if (minutes % 1440 === 0) return minutes === 1440 ? '1 day' : `${minutes / 1440} days`
  if (minutes % 60 === 0) return `${minutes / 60} h`
  if (minutes > 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`
  return `${minutes} min`
}

/** Sorted nearest-first and without repeats, the way the server stores them. */
export function toggleReminder(value: number[], minutes: number): number[] {
  const next = value.includes(minutes) ? value.filter((m) => m !== minutes) : [...value, minutes]
  return [...new Set(next)].sort((a, b) => a - b)
}
