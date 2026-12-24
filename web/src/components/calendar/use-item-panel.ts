// How an opened calendar item (components/CalendarItem.tsx) comes in and is dragged away on a phone.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { SWIPE_EASE } from '#/lib/swipe'
import { isNarrow, prefersReducedMotion } from '#/lib/viewport'

/** Slides in on a phone: from the right, as a page does; a sheet from the bottom. */
export function useSlideIn(el: React.RefObject<HTMLElement | null>, sheet: boolean) {
  useLayoutEffect(() => {
    if (!el.current || !isNarrow() || prefersReducedMotion()) return
    el.current.animate([{ transform: sheet ? 'translateY(100%)' : 'translateX(100%)' }, { transform: 'none' }], { duration: 320, easing: SWIPE_EASE })
  }, [el, sheet])
}

/** Phone sheet: dragged down by its top, it follows the finger; let go far enough (or flick) and it closes. */
export function useDragDown(handle: React.RefObject<HTMLElement | null>, box: React.RefObject<HTMLElement | null>, close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    const h = handle.current
    if (!h) return
    let y0 = 0
    let dy = 0
    let t0 = 0
    let on = false
    const down = (e: PointerEvent) => {
      if (!isNarrow() || (e.target as Element).closest('button')) return
      on = true
      y0 = e.clientY
      dy = 0
      t0 = performance.now()
      h.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (!on || !box.current) return
      dy = Math.max(0, e.clientY - y0)
      box.current.style.transform = `translateY(${dy}px)`
    }
    const up = () => {
      if (!on || !box.current) return
      on = false
      const node = box.current
      const fast = dy / Math.max(1, performance.now() - t0) > 0.5
      if (dy > node.offsetHeight * 0.3 || (fast && dy > 30)) latest.current()
      else {
        node.style.transform = ''
        node.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 200, easing: SWIPE_EASE })
      }
    }
    h.addEventListener('pointerdown', down)
    h.addEventListener('pointermove', move)
    h.addEventListener('pointerup', up)
    h.addEventListener('pointercancel', up)
    return () => {
      h.removeEventListener('pointerdown', down)
      h.removeEventListener('pointermove', move)
      h.removeEventListener('pointerup', up)
      h.removeEventListener('pointercancel', up)
    }
  }, [handle, box])
}
