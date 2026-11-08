/**
 * The calendar grid maps minutes-past-midnight to pixels. Expanded, that map is
 * the obvious linear one. Compact mode drops any stretch of the day with nothing
 * in it entirely rather than reserving room for it: a day's events sit in a
 * straight stack, each keeping its own real, duration-proportional height, with
 * no space at all between one item and the next.
 *
 * Every position on the grid goes through toPx/toMin - event tops, hour lines,
 * drag overlays, snapping. (The now line is drawn only on the linear map: compact
 * mode has no continuous axis to place it on.) Two invariants keep the calendar
 * honest:
 *
 *   1. Any drag switches the whole grid back to the linear map before it reads a
 *      coordinate (see expandForDrag in CalendarPage), so no gesture code has to
 *      reason about the stack.
 *   2. An event's own span always falls inside one segment, because segments are
 *      built from those spans (merged wherever two of them touch or overlap). So
 *      a pixel offset measured *within* a block - a grab offset, a block's
 *      height - means the same thing in both modes and survives the switch
 *      untouched. Segments carry no padding, so a caller whose block renders
 *      taller than its raw span (a minimum height, say) has to hand compactScale
 *      the span the block will really occupy, or it will overlap the next one.
 */

export const DAY_MIN = 24 * 60

export interface ScaleSegment {
  startMin: number
  endMin: number
  topPx: number
  px: number
}

export interface TimeScale {
  segments: ScaleSegment[]
  totalPx: number
  hourPx: number
  isCompact: boolean
  /** Minutes past midnight → pixels from the top of the column. */
  toPx: (min: number) => number
  /** Pixels from the top of the column → minutes past midnight. */
  toMin: (px: number) => number
}

function buildScale(
  parts: Array<{ startMin: number; endMin: number }>,
  hourPx: number,
  isCompact: boolean,
): TimeScale {
  const segments: ScaleSegment[] = []
  let top = 0
  for (const p of parts) {
    const px = ((p.endMin - p.startMin) / 60) * hourPx
    segments.push({ ...p, topPx: top, px })
    top += px
  }
  const totalPx = top

  return {
    segments,
    totalPx,
    hourPx,
    isCompact,
    toPx(min) {
      const m = Math.max(0, Math.min(min, DAY_MIN))
      for (const s of segments) {
        if (m <= s.endMin) return s.topPx + ((m - s.startMin) / (s.endMin - s.startMin)) * s.px
      }
      return totalPx
    },
    toMin(px) {
      const y = Math.max(0, Math.min(px, totalPx))
      for (const s of segments) {
        if (y <= s.topPx + s.px) return s.startMin + ((y - s.topPx) / s.px) * (s.endMin - s.startMin)
      }
      return DAY_MIN
    },
  }
}

export function linearScale(hourPx: number): TimeScale {
  return buildScale([{ startMin: 0, endMin: DAY_MIN }], hourPx, false)
}

/**
 * Builds the piecewise scale for one day from the spans it has to show. Ranges
 * are minutes past midnight and need not be sorted, disjoint, or non-empty. A
 * day with nothing in it produces zero segments (and so a zero-height column) -
 * there is no placeholder band, the point of compact mode is that empty time
 * simply isn't drawn.
 */
export function compactScale(
  ranges: Array<[number, number]>,
  hourPx: number,
): TimeScale {
  const sorted = ranges
    .map(([s, e]) => [Math.max(0, s), Math.min(DAY_MIN, e)] as [number, number])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0])

  // Merge only where ranges actually touch or overlap, so simultaneous events
  // keep their real relative position within one segment. Everything else
  // becomes its own segment and stacks directly under the one before it - the
  // gap between them is dropped, not drawn, regardless of how big it is. No
  // padding is added around a range: a segment is exactly the span it was given,
  // so consecutive blocks end up flush against one another.
  const merged: Array<[number, number]> = []
  for (const [s, e] of sorted) {
    const last = merged[merged.length - 1]
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else merged.push([s, e])
  }

  const parts = merged.map(([startMin, endMin]) => ({ startMin, endMin }))
  return buildScale(parts, hourPx, true)
}

/** Closest two gutter labels may sit, in px (a label is ~12px tall). */
export const GUTTER_LABEL_GAP_PX = 14

/**
 * Minutes the hour gutter labels for one scale, with their pixel offsets.
 * Linear: every whole hour except the day's two edges. Compact: segments stack
 * flush, so the hours either side of a dropped gap would land on one pixel -
 * each segment is labelled at its own start instead, then any whole hour inside
 * it that keeps clear of the label above.
 */
export function gutterLabels(scale: TimeScale, minGapPx = GUTTER_LABEL_GAP_PX): Array<{ min: number; px: number }> {
  const out: Array<{ min: number; px: number }> = []
  if (!scale.isCompact) {
    for (let m = 60; m < DAY_MIN; m += 60) out.push({ min: m, px: scale.toPx(m) })
    return out
  }
  let lastPx = -Infinity
  for (const seg of scale.segments) {
    const candidates = [seg.startMin]
    for (let m = Math.floor(seg.startMin / 60) * 60 + 60; m < seg.endMin; m += 60) candidates.push(m)
    for (const m of candidates) {
      const px = seg.topPx + ((m - seg.startMin) / (seg.endMin - seg.startMin)) * seg.px
      if (px - lastPx < minGapPx) continue
      out.push({ min: m, px })
      lastPx = px
    }
  }
  return out
}
