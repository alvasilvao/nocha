import { useEffect, useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'

/** How far off the screen counts as near: far enough that it's ready by the time it's scrolled to. */
const MARGIN_PX = 1500
/** How long a channel stays on what it was opened at, unless scrolled by hand (ChannelRoute.tsx). */
const LANDING_MS = 2500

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
 * shows then can be taller or shorter than before, right away or once an editor measures itself: above the screen,
 * that mustn't move what's being read. Browsers' own scroll anchoring doesn't see to it: Safari has none, and the others
 * have nothing to hold on to when all that's on the screen is an editor, which opts out of it.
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
    const watch = new IntersectionObserver((seen) => seen.some((x) => x.isIntersecting) && setNear(true), {
      root: scrollerOf(el),
      rootMargin: `${MARGIN_PX}px 0px`,
    })
    watch.observe(el)
    return () => watch.disconnect()
  }, [near, ref])
  useEffect(() => (ref.current ? holdPlace(ref.current, scrollerOf(ref.current)) : undefined), [ref])
  return near
}

/** A box that keeps its place: what's in it that can change height (with the height it had), and what stops it. */
type Held = { watch: ResizeObserver; els: Map<HTMLElement, number>; stop: () => void }
const holding = new Map<HTMLElement, Held>()

/** How far under the box's top reading starts: about its header. */
const HEADER_PX = 56

/**
 * Keeps what's being read where it is when an element above it, or the part of one above it, changes height: the
 * first line on the screen stays put. Returns what stops it.
 */
function holdPlace(el: HTMLElement, root: HTMLElement | null) {
  const box = root ?? (document.scrollingElement as HTMLElement | null)
  if (!box) return
  const held = holding.get(box) ?? hold(box, root)
  held.els.set(el, el.offsetHeight)
  held.watch.observe(el)
  return () => {
    held.els.delete(el)
    held.watch.unobserve(el)
    if (held.els.size) return
    held.stop()
    holding.delete(box)
  }
}

function hold(box: HTMLElement, root: HTMLElement | null): Held {
  const els = new Map<HTMLElement, number>()
  // The first lines on the screen, and where they were. A few, and
  // the top of the next element: an editor may draw a line anew, or use it for other words.
  let lines: { el: Element; words: string | null; top: number }[] = []
  let next: { el: Element; top: number } | undefined
  let scrolled = box.scrollTop
  const look = () => {
    next = undefined
    scrolled = box.scrollTop
    const from = (root ? root.getBoundingClientRect().top : 0) + HEADER_PX
    const to = from + box.clientHeight
    lines = []
    for (const el of els.keys()) {
      const r = el.getBoundingClientRect()
      if (r.bottom <= from || r.top >= to) continue
      if (r.top > from && !next) next = { el, top: r.top }
      for (const line of el.querySelectorAll('.cm-line')) {
        if (lines.length === 4) break
        const at = line.getBoundingClientRect()
        if (at.bottom > from && at.top < to && at.height) lines.push({ el: line, words: line.textContent, top: at.top })
      }
    }
  }
  // Until it's landed the page itself stays on what it was opened at, and both would move it twice.
  let landed = false
  const land = () => {
    landed = true
    clearTimeout(timer)
    for (const e of BY_HAND) window.removeEventListener(e, land, true)
  }
  const timer = setTimeout(land, LANDING_MS)
  for (const e of BY_HAND) window.addEventListener(e, land, { capture: true, passive: true })
  /** `by`: how far it was scrolled since the last look. */
  const keep = (by: number) => {
    const changed = [...els].filter(([el, height]) => el.offsetHeight !== height).map(([el]) => el)
    for (const el of changed) els.set(el, el.offsetHeight)
    // The one being written in sees to it itself.
    if (landed && changed.some((el) => !el.contains(document.activeElement))) {
      const line = lines.find((l) => l.el.isConnected && l.el.textContent === l.words) ?? next
      const off = line ? line.el.getBoundingClientRect().top - (line.top - by) : 0
      if (Math.abs(off) >= 1) box.scrollTop += off
    }
    look()
  }
  // A height can have changed just before a scroll is told of, or be told of by itself. By itself, any scroll is
  // the browser's own doing: a box that got shorter near its end.
  const onScroll = () => keep(box.scrollTop - scrolled)
  const watch = new ResizeObserver(() => keep(0))
  // Of the window or of the box: both pass here.
  window.addEventListener('scroll', onScroll, { capture: true, passive: true })
  box.style.setProperty('overflow-anchor', 'none')
  const held: Held = {
    watch,
    els,
    stop: () => {
      land()
      watch.disconnect()
      window.removeEventListener('scroll', onScroll, true)
      box.style.removeProperty('overflow-anchor')
    },
  }
  holding.set(box, held)
  return held
}
