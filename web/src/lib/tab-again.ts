// A tab tapped again while its page is on screen and already at the top (components/NavRail.tsx):
// the event a page listens for to take its own next step (Calendar and the Journal: back to today).
import { useEffect, useRef } from 'react'
import type { TabPath } from '#/lib/settings'

export const TAB_AGAIN = 'nocha:tab-again'

/** Runs `run` when the tab for `path` is tapped again. */
export function useTabAgain(path: TabPath, run: () => void) {
  const latest = useRef(run)
  useEffect(() => {
    latest.current = run
  })
  useEffect(() => {
    const on = (e: Event) => (e as CustomEvent<TabPath>).detail === path && latest.current()
    window.addEventListener(TAB_AGAIN, on)
    return () => window.removeEventListener(TAB_AGAIN, on)
  }, [path])
}
