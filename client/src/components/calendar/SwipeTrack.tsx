import type { CSSProperties, ReactNode, Ref } from 'react'

/**
 * One horizontally swipeable strip of day cells: the header row, the all-day row, the grid and the
 * Due row each sit in one, and a swipe moves all of them together. The page translates the first
 * child of the registered element directly, without re-rendering. `prev` / `next` are the views
 * either side, drawn just off-screen and shown only while the track is displaced: at rest they
 * would sit over the hour gutter.
 */
export function SwipeTrack({ register, prev, next, className = '', style, children }: {
  register: Ref<HTMLDivElement>
  prev?: ReactNode
  next?: ReactNode
  className?: string
  style?: CSSProperties
  children: ReactNode
}) {
  return (
    <div ref={register} className={`group/swipe relative flex min-w-0 flex-1 ${className}`} style={style}>
      <div className="relative flex min-w-0 flex-1">
        {prev != null && (
          <div aria-hidden className="pointer-events-none invisible absolute inset-y-0 right-full flex w-full overflow-hidden group-data-[swiping]/swipe:visible">{prev}</div>
        )}
        {children}
        {next != null && (
          <div aria-hidden className="pointer-events-none invisible absolute inset-y-0 left-full flex w-full overflow-hidden group-data-[swiping]/swipe:visible">{next}</div>
        )}
      </div>
    </div>
  )
}
