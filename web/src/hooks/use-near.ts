import { useEffect, useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'

/** How far off the screen counts as near: far enough that it's ready by the time it's scrolled to. */
const MARGIN_PX = 1500
/** How long what's in it takes to settle once it's shown (an editor measures itself after it's made). */
const SETTLE_MS = 1000

/** What scrolling by hand starts with. */
const BY_HAND = ['wheel', 'touchstart', 'keydown', 'pointerdown']

/** What scrolls this element: a box, or null for the window. */
function scrollerOf(el: HTMLElement) {
  let box = el.parentElement
  while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement
  return box === document.documentElement || box === document.body ? null : box
}

/**
 * Whether an element is, or ever was, on the screen or near it (or the page's address points at it, #m48). What it
 * shows then can be taller than before: above the screen, that mustn't move what's being read. Browsers see to
 * that themselves (scroll anchoring), but for Safari.
 */
export function useNear(ref: RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(false)
  useLayoutEffect(() => {
    const at = /^#(m\d+)/.exec(location.hash)?.[1]
    if (at && ref.current?.closest(`#${at}`)) setNear(true)
  }, [ref])
  useEffect(() => {
    const el = ref.current
    if (near || !el) return
    const root = scrollerOf(el)
    // Until then the page itself stays on what it was opened at (ChannelRoute.tsx), and both would move it twice.
    let byHand = false
    const scrolls = () => void (byHand = true)
    for (const e of BY_HAND) window.addEventListener(e, scrolls, { capture: true, passive: true })
    const stop = () => {
      watch.disconnect()
      for (const e of BY_HAND) window.removeEventListener(e, scrolls, true)
    }
    const watch = new IntersectionObserver(
      (seen) => {
        if (!seen.some((x) => x.isIntersecting)) return
        stop()
        if (byHand && !CSS.supports('overflow-anchor', 'auto')) holdPlace(el, root)
        setNear(true)
      },
      { root, rootMargin: `${MARGIN_PX}px 0px` },
    )
    watch.observe(el)
    return stop
  }, [near, ref])
  return near
}

/** For a moment, when an element above the screen changes height, scrolls by as much. */
function holdPlace(el: HTMLElement, root: HTMLElement | null) {
  let height = el.offsetHeight
  const watch = new ResizeObserver(() => {
    const by = el.offsetHeight - height
    height += by
    const top = root ? root.getBoundingClientRect().top : 0
    if (by && el.getBoundingClientRect().bottom - by <= top) (root ?? document.scrollingElement)?.scrollBy(0, by)
  })
  watch.observe(el)
  setTimeout(() => watch.disconnect(), SETTLE_MS)
}
