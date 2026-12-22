import { useSyncExternalStore } from 'react'

/** Tailwind's `xl`, where pages switch to full-width columns. */
export const WIDE_QUERY = '(min-width: 80rem)'

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mql = window.matchMedia(query)
      mql.addEventListener('change', notify)
      return () => mql.removeEventListener('change', notify)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}
