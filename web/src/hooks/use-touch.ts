// What kind of screen this is, kept up to date; on the server, neither.
import { useSyncExternalStore } from 'react'
import { PHONE_LAYOUT } from '#/lib/viewport'

const media = (query: string) => {
  const subscribe = (changed: () => void) => {
    const m = window.matchMedia(query)
    m.addEventListener('change', changed)
    return () => m.removeEventListener('change', changed)
  }
  return () =>
    useSyncExternalStore(
      subscribe,
      () => window.matchMedia(query).matches,
      () => false,
    )
}

/**
 * Whether this is a finger's device. There the phone's own date and time pickers are the better
 * ones; with a mouse, Nocha shows its own (components/ui/date-time.tsx).
 */
export const useTouch = media('(pointer: coarse)')

/** The phone's layout, as lib/viewport.ts's isNarrow. */
export const useNarrow = media(PHONE_LAYOUT)
