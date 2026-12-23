// Whether this is a finger's device. There the phone's own date and time pickers are the better
// ones; with a mouse, Nocha shows its own (components/ui/date-time.tsx).
import { useSyncExternalStore } from 'react'

const QUERY = '(pointer: coarse)'

const subscribe = (changed: () => void) => {
  const m = window.matchMedia(QUERY)
  m.addEventListener('change', changed)
  return () => m.removeEventListener('change', changed)
}

export const useTouch = () =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  )
