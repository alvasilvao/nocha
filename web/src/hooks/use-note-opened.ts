import { useEffect } from 'react'
import { markOpened } from '#/functions/notes'
import { aside } from '#/lib/server-fetch'

/** On screen this long, a note was opened: not one passed with the arrow keys in the tree, or by a wrong tap. */
const OPENED_MS = 2000

/** This note (by its id), or this post's (by its message's), goes on top of Recent once it's been looked at. */
export function useNoteOpened(what: string | number | undefined) {
  useEffect(() => {
    if (what === undefined) return
    const t = setTimeout(() => {
      if (document.visibilityState === 'visible') void markOpened({ data: what, fetch: aside })?.catch(() => {})
    }, OPENED_MS)
    return () => clearTimeout(t)
  }, [what])
}
