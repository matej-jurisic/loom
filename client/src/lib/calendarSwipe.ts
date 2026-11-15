// Horizontal swipe paging for the calendar grid. The grid follows the finger while it
// is down; these decide where it settles once the finger lifts.

/** Finger travel before a horizontal swipe starts moving the grid. Below the long-press's own 15px tolerance. */
export const SWIPE_SLOP_PX = 10
/** Release speed (px/ms) that counts as a flick and pages a whole view. */
export const FLING_PX_PER_MS = 0.35
/** Only the last stretch of the gesture counts toward release speed. */
export const VELOCITY_WINDOW_MS = 80

export interface SwipeSample {
  t: number
  x: number
}

/** Finger speed at release, px/ms; negative is leftward. */
export function releaseVelocity(samples: SwipeSample[]): number {
  if (samples.length < 2) return 0
  const last = samples[samples.length - 1]
  let first = samples[0]
  for (const s of samples) {
    if (last.t - s.t <= VELOCITY_WINDOW_MS) { first = s; break }
  }
  const dt = last.t - first.t
  return dt > 0 ? (last.x - first.x) / dt : 0
}

/**
 * Days to move once the finger lifts; positive is forward (later dates). The grid
 * sits `offsetPx` from rest, positive when dragged right (towards earlier days).
 *
 * A flick in the drag's own direction pages a full view. A flick back against it
 * stops at the next day boundary in the flick's direction. Anything slower lands
 * on the nearest day. Never more than one view either way.
 */
export function swipeSettleDays(offsetPx: number, velocity: number, colWidth: number, pageDays: number): number {
  if (colWidth <= 0) return 0
  const cols = -offsetPx / colWidth
  let days: number
  if (Math.abs(velocity) >= FLING_PX_PER_MS && offsetPx !== 0) {
    const flickDir = velocity < 0 ? 1 : -1
    const dragDir = offsetPx < 0 ? 1 : -1
    days = flickDir === dragDir ? flickDir * pageDays : flickDir > 0 ? Math.ceil(cols) : Math.floor(cols)
  } else {
    days = Math.round(cols)
  }
  days = Math.max(-pageDays, Math.min(pageDays, days))
  return days === 0 ? 0 : days
}

/**
 * Months to move once a month-view swipe lifts: -1, 0 or 1, positive forward. Pages past a
 * quarter of the width, or on a flick in the drag's own direction.
 */
export function monthSwipeStep(offsetPx: number, velocity: number, width: number): number {
  if (width <= 0 || offsetPx === 0) return 0
  const dir = offsetPx < 0 ? 1 : -1
  const flick = Math.abs(velocity) >= FLING_PX_PER_MS
  if (flick) return (velocity < 0 ? 1 : -1) === dir ? dir : 0
  return Math.abs(offsetPx) > width / 4 ? dir : 0
}
