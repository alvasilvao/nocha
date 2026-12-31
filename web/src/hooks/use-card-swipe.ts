import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { RefObject } from 'react'
import { BACK_EDGE_PX, SWIPE_EASE, cardCommits, cardDrag, ownsSideways, reset, selectingText, trackSpeed } from '#/lib/swipe'
import { prefersReducedMotion } from '#/lib/viewport'

export type Side = 'left' | 'right'

/** The card `dx` along: tilted that way, and what letting go does ([data-swipe-side], inside it) showing. */
function look(card: HTMLElement, dx: number) {
  const f = Math.min(1, Math.abs(dx) / (card.clientWidth * 0.3))
  return { card: { transform: `translateX(${dx}px) rotate(${(dx / card.clientWidth) * 9}deg)` }, side: dx > 0 ? 'right' : 'left', opacity: String(f) }
}
const signs = (card: HTMLElement) => [...card.querySelectorAll<HTMLElement>('[data-swipe-side]')]

/**
 * A card of CardsPage swiped away by touch: it follows the finger, and past a third of its width, or
 * flicked, flies off to that side and `onGone` runs; otherwise it springs back. From the left edge of the
 * screen a drag is still the page's own, back (the card is data-no-swipe-back). `at`: which card it is.
 * Returns how a button sends it off the same way.
 */
export function useCardSwipe(box: RefObject<HTMLElement | null>, at: number, onGone: (side: Side) => void) {
  const latest = useRef(onGone)
  latest.current = onGone
  const busy = useRef(false)

  const slide = (card: HTMLElement, from: number, to: number) => {
    const [a, b] = [look(card, from), look(card, to)]
    const opts = { duration: 220, easing: SWIPE_EASE, fill: 'forwards' as const }
    const side = look(card, to || from).side
    for (const s of signs(card)) if (s.dataset.swipeSide === side) s.animate([{ opacity: a.opacity }, { opacity: b.opacity }], opts)
    return card.animate([a.card, b.card], opts).finished
  }
  const go = async (side: Side, from = 0) => {
    const card = box.current
    if (!card || busy.current) return
    busy.current = true
    try {
      if (!prefersReducedMotion()) await slide(card, from, (side === 'right' ? 1.25 : -1.25) * window.innerWidth).catch(() => {})
      if (box.current !== card) {
        // Undo may have moved this card behind the new front while it was sliding.
        if (card.isConnected) reset(card, ...signs(card))
        return
      }
      // Commit the new front before deciding whether a rejected double tap needs a reset.
      // A frame callback can run while React still has the outgoing card mounted.
      flushSync(() => latest.current(side))
      if (box.current === card) reset(card, ...signs(card))
    } finally {
      busy.current = false
    }
  }
  const goRef = useRef(go)
  goRef.current = go

  useEffect(() => {
    const card = box.current
    if (!card) return
    type Drag = { x0: number; y0: number; on: boolean; dx: number; lastX: number; lastT: number; v: number }
    let drag: Drag | null = null
    const onStart = (e: TouchEvent) => {
      drag = null
      if (busy.current || e.touches.length !== 1) return
      const t = e.touches[0]
      if (t.clientX <= BACK_EDGE_PX || ownsSideways(e.target, true)) return
      drag = { x0: t.clientX, y0: t.clientY, on: false, dx: 0, lastX: t.clientX, lastT: e.timeStamp, v: 0 }
    }
    const onMove = (e: TouchEvent) => {
      const d = drag
      if (!d) return
      const t = e.touches[0]
      const dx = t.clientX - d.x0
      if (!d.on) {
        const is = selectingText() ? 'no' : cardDrag(dx, t.clientY - d.y0)
        if (is === 'no') drag = null
        else if (is === 'hold' && e.cancelable) e.preventDefault()
        if (is !== 'swipe') return
        d.on = true
      }
      if (e.cancelable) e.preventDefault()
      trackSpeed(d, t.clientX, e.timeStamp)
      d.dx = dx
      const now = look(card, dx)
      Object.assign(card.style, now.card)
      for (const s of signs(card)) s.style.opacity = s.dataset.swipeSide === now.side ? now.opacity : '0'
    }
    const onEnd = async (e: TouchEvent) => {
      const d = drag
      drag = null
      if (!d?.on) return
      // Stopped before letting go: no flick any more.
      const v = e.timeStamp - d.lastT > 80 ? 0 : d.v
      if (e.type === 'touchend' && cardCommits(d.dx, v, card.clientWidth)) return goRef.current(d.dx > 0 ? 'right' : 'left', d.dx)
      busy.current = true
      await slide(card, d.dx, 0).catch(() => {})
      reset(card, ...signs(card))
      busy.current = false
    }
    card.addEventListener('touchstart', onStart, { passive: true })
    card.addEventListener('touchmove', onMove, { passive: false })
    card.addEventListener('touchend', onEnd)
    card.addEventListener('touchcancel', onEnd)
    return () => {
      card.removeEventListener('touchstart', onStart)
      card.removeEventListener('touchmove', onMove)
      card.removeEventListener('touchend', onEnd)
      card.removeEventListener('touchcancel', onEnd)
    }
  }, [box, at])

  return (side: Side) => void go(side)
}
