/** "Show on Plan [n] days before": empty inherits, and the placeholder shows what it inherits. */
export function PlanLeadField({ id, value, onChange, inherited, error, onEnter }: {
  id: string
  value: string
  onChange: (value: string) => void
  /** The lead time an empty field falls back to; null is no limit, 'off' is not shown. */
  inherited: number | null | 'off'
  error?: string
  onEnter?: () => void
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        Show on Plan <span className="font-normal text-muted-foreground">(optional)</span>
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          placeholder={inherited === null ? 'All' : inherited === 'off' ? 'Off' : String(inherited)}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) onEnter() }}
          className={`h-10 w-20 rounded-lg border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring ${
            error ? 'border-destructive' : 'border-input'
          }`}
        />
        <span className="text-sm text-muted-foreground">days before</span>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

export const PLAN_LEAD_ERROR = 'Enter a whole number of days from 0 to 365, or leave it empty.'
