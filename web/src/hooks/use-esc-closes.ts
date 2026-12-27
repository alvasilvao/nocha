import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { closeSide } from '#/lib/note-list'
import { isWide } from '#/lib/viewport'

/** On a computer, Esc closes what's beside the page, from the page too (an editor has its own), unless something else takes it: a box, a menu, a dialog. */
export function useEscCloses() {
  const router = useRouter()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.shiftKey || e.defaultPrevented || !isWide()) return
      const t = e.target as HTMLElement | null
      if (t?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t?.tagName ?? '') || document.querySelector('[role="dialog"], [role="menu"]')) return
      closeSide(router)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [router])
}
