import { useRouter } from '@tanstack/react-router'
import { useEffect, type RefObject } from 'react'
import { SIDE_PANE_ATTR } from '#/hooks/use-open-note'
import { closeSide } from '#/lib/note-list'
import { isWide } from '#/lib/viewport'

/** On a computer, Esc closes what's beside the page, from the page too (an editor has its own), unless something else takes it: a box, a menu, a dialog. */
export function useEscCloses(thread?: { box: RefObject<HTMLElement | null>; close: () => void }) {
  const router = useRouter()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat || e.defaultPrevented || !isWide()) return
      // A note or another thread opened beside this thread takes precedence.
      const pane = document.querySelector(`[${SIDE_PANE_ATTR}]`)
      if (thread && (!thread.box.current || (pane && pane !== thread.box.current))) return
      const t = e.target as HTMLElement | null
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      const reply = t?.tagName === 'TEXTAREA' && thread?.box.current?.contains(t)
      if (!reply && (t?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? ''))) return
      if (thread) thread.close()
      else closeSide(router)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [router, thread])
}
