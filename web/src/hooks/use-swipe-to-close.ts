import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { BACK_EDGE_PX, backCommits, backDrag, keepsDrag, paintBack, reset, selectingText, slideBack, trackSpeed } from '#/lib/swipe'
import { isNarrow } from '#/lib/viewport'

/**
 * Phone: what's open over a page (a thread over its channel, a thing over the calendar) closes with
 * a swipe right, as a page goes back (hooks/use-edge-swipe-back.ts, which leaves these to this:
 * data-swipe-close). It follows the finger, from the left edge or anywhere on it when the drag is
 * clearly sideways; let go past a third of the screen, or flick, and it slides away and `close`
 * runs; otherwise it springs back.
 *
 * `under` is what it closes back to, when that's on the page but hidden (the channel under its
 * thread): shown fixed underneath while dragging, as the edge swipe shows the list, and `reveal`
 * scrolls it to where closing will open it. Whoever hides it puts its styles back once closed
 * (lib/swipe.ts reset). Without `under`, what's underneath shows as it is (the calendar). `key`: what's
 * open, when the box comes and goes on a page that stays (a thread in its channel).
 */
export function useSwipeToClose(
  box: RefObject<HTMLElement | null>,
  close: () => void,
  opts: { under?: () => HTMLElement | null; reveal?: (under: HTMLElement) => void; key?: unknown } = {},
) {
  const latest = useRef({ close, ...opts })
  latest.current = { close, ...opts }
  useEffect(() => {
    const node = box.current
    if (!node) return
    type Drag = { x0: number; y0: number; on: boolean; dx: number; lastX: number; lastT: number; v: number; under: HTMLElement | null }
    let drag: Drag | null = null
    let busy = false

    const lift = (): HTMLElement | null => {
      const under = latest.current.under?.() ?? null
      if (under) {
        Object.assign(under.style, { display: 'block', position: 'fixed', inset: '0', zIndex: '0', overflow: 'hidden', pointerEvents: 'none' })
        latest.current.reveal?.(under)
      }
      // In the page's flow (a thread): above what's under it, on the page's background.
      if (getComputedStyle(node).position === 'static') Object.assign(node.style, { position: 'relative', zIndex: '1', minHeight: '100dvh' })
      Object.assign(node.style, { background: 'var(--background)', boxShadow: '-8px 0 24px oklch(0 0 0 / 18%)', willChange: 'transform' })
      return under
    }

    const onStart = (e: TouchEvent) => {
      drag = null
      if (busy || e.touches.length !== 1 || !isNarrow()) return
      const t = e.touches[0]
      if (t.clientX > BACK_EDGE_PX && keepsDrag(e.target)) return
      drag = { x0: t.clientX, y0: t.clientY, on: false, dx: 0, lastX: t.clientX, lastT: e.timeStamp, v: 0, under: null }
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
          return
        }
        if (is !== 'swipe') {
          if (is === 'hold' && e.cancelable) e.preventDefault()
          return
        }
        d.on = true
        d.under = lift()
      }
      if (e.cancelable) e.preventDefault()
      trackSpeed(d, t.clientX, e.timeStamp)
      d.dx = Math.max(0, dx)
      paintBack(node, d.under, d.dx)
    }
    const onEnd = async () => {
      const d = drag
      drag = null
      if (!d?.on) return
      busy = true
      const commit = backCommits(d.dx, d.v)
      const done = slideBack(node, d.under, d.dx, commit ? window.innerWidth : 0)
      try {
        await done.catch(() => {})
        if (commit) latest.current.close()
        else reset(node, d.under)
      } finally {
        busy = false
      }
    }

    node.addEventListener('touchstart', onStart, { passive: true })
    node.addEventListener('touchmove', onMove, { passive: false })
    node.addEventListener('touchend', onEnd)
    node.addEventListener('touchcancel', onEnd)
    return () => {
      node.removeEventListener('touchstart', onStart)
      node.removeEventListener('touchmove', onMove)
      node.removeEventListener('touchend', onEnd)
      node.removeEventListener('touchcancel', onEnd)
    }
  }, [box, opts.key])
}
