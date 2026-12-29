import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import type { RefObject } from 'react'
import { backEntry, backIsHome, goBack, hasPhoneBack } from '#/lib/page-transition'
import { shellPath } from '#/lib/page-shell'
import { homeToTop } from '#/lib/page-top'
import { BACK_EDGE_PX, backCommits, backDrag, followTouch, keepsDrag, paintBack, reset, selectingText, shownPath, slideBack, trackSpeed } from '#/lib/swipe'
import { isNarrow, isStandalone } from '#/lib/viewport'

/**
 * iOS-style swipe back for the Home Screen app, which has no browser swipe of its own: drag a page
 * to the right, from the left edge or anywhere on it (as iOS 26 apps do), and it follows the finger, with the channel list (or notes tree) underneath
 * as the ‹ arrow would show it. Let go past a third of the screen, or flick, and it goes back
 * exactly as the arrow does; otherwise it springs back. In a Safari tab the edge belongs to
 * Safari's own swipe, so this stays off there.
 *
 * `page` is the pane on screen; `under` is the home panel, hidden on a page, shown under it while
 * dragging.
 *
 * Away from the edge the drag has to be clearly sideways, and it doesn't start in a text field or
 * on a code block or table that can still scroll left: those keep the drag for themselves.
 */
export function useEdgeSwipeBack(page: RefObject<HTMLElement | null>, under: RefObject<HTMLElement | null>) {
  const router = useRouter()
  useEffect(() => {
    if (!isStandalone()) return
    type Drag = { x0: number; y0: number; on: boolean; dx: number; lastX: number; lastT: number; v: number }
    let drag: Drag | null = null
    let busy = false

    // Show the home panel fixed under the page, scrolled to where Back will open it.
    const lift = () => {
      const p = page.current
      const u = under.current
      if (!p || !u) return
      // Going back to another page (#daily, Calendar): not the list underneath, a plain backdrop.
      if (backIsHome(router)) {
        Object.assign(u.style, { display: 'block', position: 'fixed', inset: '0', zIndex: '0', overflow: 'hidden' })
        u.scrollTop = backEntry(router)?.y ?? 0
      }
      Object.assign(p.style, {
        position: 'relative',
        zIndex: '1',
        minHeight: '100dvh',
        background: 'var(--background)',
        boxShadow: '-8px 0 24px oklch(0 0 0 / 18%)',
        willChange: 'transform',
      })
    }
    const { listen, unlisten } = followTouch(
      (e) => onMove(e),
      () => void onEnd(),
    )

    const onStart = (e: TouchEvent) => {
      // A swipe whose end never arrived: put the page back rather than leave it half moved.
      if (drag) {
        unlisten()
        if (drag.on) reset(page.current, under.current)
        drag = null
      }
      if (busy || e.touches.length !== 1 || !isNarrow()) return
      const t = e.touches[0]
      if (t.clientX > BACK_EDGE_PX && keepsDrag(e.target)) return
      // A thread over its channel closes with its own swipe (hooks/use-swipe-to-close.ts).
      if (e.target instanceof Element && e.target.closest('[data-swipe-close]')) return
      // A page still loading goes back too, to the one under it.
      if (!hasPhoneBack(shellPath(router) ?? shownPath(router))) return
      drag = { x0: t.clientX, y0: t.clientY, on: false, dx: 0, lastX: t.clientX, lastT: e.timeStamp, v: 0 }
      listen(e.target)
    }
    const onMove = (e: TouchEvent) => {
      const d = drag
      if (!d) return
      const t = e.touches[0]
      const dx = t.clientX - d.x0
      const dy = t.clientY - d.y0
      if (!d.on) {
        const is = selectingText() ? 'no' : backDrag(d.x0, dx, dy)
        if (is === 'no') {
          drag = null
          return unlisten()
        }
        if (is !== 'swipe') {
          if (is === 'hold' && e.cancelable) e.preventDefault()
          return
        }
        d.on = true
        lift()
      }
      if (e.cancelable) e.preventDefault()
      trackSpeed(d, t.clientX, e.timeStamp)
      d.dx = Math.max(0, dx)
      paintBack(page.current, under.current, d.dx)
    }
    const onEnd = async () => {
      const d = drag
      drag = null
      unlisten()
      if (!d?.on) return
      busy = true
      const commit = backCommits(d.dx, d.v)
      try {
        // Rejects when something cancels the animation (the layout resetting): go on regardless.
        await slideBack(page.current, under.current, d.dx, commit ? window.innerWidth : 0).catch(() => {})
        // Going back: the layout swaps page for home panel and the effect in Layout clears these
        // styles in the same frame. Staying: clear them now.
        if (commit) goBack(router, 'swipe')
        else {
          reset(page.current, under.current)
          // It was scrolled to where Back would open it. (Under a page still loading, it's the page on screen.)
          if (shownPath(router) !== '/') homeToTop(under.current)
        }
      } finally {
        // Otherwise one failed swipe leaves every later one ignored until the app reloads.
        busy = false
      }
    }

    document.addEventListener('touchstart', onStart, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onStart)
      unlisten()
    }
  }, [router, page, under])
}
