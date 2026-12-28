// Ways to put a phone's keyboard away besides its own ✓: drag down from the reply box, or tap a post.
// Scrolling leaves it up, to read on while writing. What's typed stays in the box.
import { useEffect } from 'react'
import type { RefObject } from 'react'
import { followTouch } from '#/lib/swipe'

/** How far the finger goes before the drag is taken: before iOS starts moving the page with it. */
const LOCK_PX = 4
/** How far down closes it. */
const CLOSE_PX = 32
/** A tap moves less than this. */
const TAP_PX = 10
/** A finger held longer is after something else: the cursor, a selection, a post's menu. */
const HOLD_MS = 300

const CONTROL = 'a, button, input, textarea, select, summary, label, audio, video, [role="button"], [role="menu"], [contenteditable="true"], [data-selecting]'

/** Something under the finger, up to the box, that's scrolled down: a drag down scrolls it back. */
function scrolled(from: Element, box: Element) {
  for (let el: Element | null = from; el && box.contains(el); el = el.parentElement) if (el.scrollTop > 0) return true
  return false
}

/** `box`: the reply box with its buttons; `field`: what's typed in. Only with the keyboard on screen (data-keyboard, use-keyboard-settle.ts). */
export function useKeyboardClose(box: RefObject<HTMLElement | null>, field: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let touch: { x: number; y: number; at: number; kind: 'box' | 'post'; taken: boolean } | null = null
    const stop = () => {
      unlisten()
      touch = null
    }
    const { listen, unlisten } = followTouch(
      (e) => {
        const t = e.touches[0]
        if (!touch || !t || e.touches.length > 1) return stop()
        const dx = t.clientX - touch.x
        const dy = t.clientY - touch.y
        if (touch.kind === 'post') {
          if (Math.hypot(dx, dy) > TAP_PX) stop()
          return
        }
        if (!touch.taken) {
          if (Math.hypot(dx, dy) < LOCK_PX) return
          if (dy <= Math.abs(dx) || Date.now() - touch.at > HOLD_MS || !e.cancelable) return stop()
          touch.taken = true
        }
        if (e.cancelable) e.preventDefault()
        if (dy > CLOSE_PX) field.current?.blur()
      },
      (e) => {
        const tapped = touch?.kind === 'post' && e.type === 'touchend' && Date.now() - touch.at < HOLD_MS && e.cancelable
        stop()
        if (!tapped) return
        // No click follows: the tap only closes the keyboard, and doesn't open the post's thread.
        e.preventDefault()
        field.current?.blur()
      },
    )
    const onStart = (e: TouchEvent) => {
      stop()
      const el = e.target
      if (e.touches.length !== 1 || !(el instanceof Element) || !box.current || !field.current) return
      if (document.activeElement !== field.current || !document.documentElement.hasAttribute('data-keyboard')) return
      const inBox = box.current.contains(el)
      if (inBox ? scrolled(el, box.current) : !el.closest('article') || el.closest(CONTROL)) return
      touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: Date.now(), kind: inBox ? 'box' : 'post', taken: false }
      listen(el)
    }
    document.addEventListener('touchstart', onStart, { passive: true, capture: true })
    return () => {
      stop()
      document.removeEventListener('touchstart', onStart, { capture: true })
    }
  }, [box, field])
}
