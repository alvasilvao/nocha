import { useEffect, useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'

/** How far off the screen counts as near: far enough that it's ready by the time it's scrolled to. */
const MARGIN_PX = 1500
/** How long a channel stays on what it was opened at, unless scrolled by hand (ChannelRoute.tsx). */
const LANDING_MS = 2500

/** What scrolling by hand starts with. */
const BY_HAND = ['wheel', 'touchstart', 'keydown', 'pointerdown']
/** What scrolls after a press, by hand or as the cursor moves. */
const SCROLLS = ['wheel', 'touchmove', 'keydown']
const TOUCHES = ['touchstart', 'touchend', 'touchcancel'] as const

/** What scrolls this element: a box, or null for the window. */
export function scrollerOf(el: HTMLElement) {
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
type Held = { watch: ResizeObserver; els: Map<HTMLElement, number>; placed: () => void; stop: () => void }
const holding = new Map<HTMLElement, Held>()

/** How far under the box's top reading starts: about its header. */
const HEADER_PX = 56
/** How long what was pressed is what stays put: until what it does (another line's marks, a pane beside) is drawn. */
const PRESS_MS = 1500
/** How long its place is looked at on every frame. */
const FOLLOW_MS = 400
/** With no scroll for this long, and no finger on it, the page is at rest. */
const REST_MS = 150
/** A pointer held down and moved further than this selects text, which can scroll the page. */
const DRAG_PX = 4

/** The page was just put where it goes (lib/keep-place.ts): what's on the screen now is what stays, not moved once more. */
export function placed() {
  for (const held of holding.values()) held.placed()
}

/**
 * Keeps what's being read where it is when an element above it, or the part of one above it, changes height: the
 * first line on the screen stays put, or just after a press, the line pressed. Returns what stops it.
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
  // What scrolls: the box, or with a thread open beside, one in it (ChannelRoute.tsx).
  const scroller = () => {
    const el = els.keys().next().value
    return (el?.isConnected && scrollerOf(el)) || box
  }
  let scrolling = box
  let scrolled = box.scrollTop
  // The line pressed, and where it was. Until I scroll by hand, all scrolling is the page's own doing.
  let pressed: { el: Element; top: number; x: number; y: number; at: number } | null = null
  const press = (e: PointerEvent) => {
    const t = e.target instanceof Element ? e.target : null
    const el = t && [...els.keys()].some((x) => x.contains(t)) ? (t.closest('.cm-line') ?? t) : null
    pressed = el && { el, top: el.getBoundingClientRect().top, x: e.clientX, y: e.clientY, at: Date.now() }
    cancelAnimationFrame(frame)
    if (pressed) frame = requestAnimationFrame(follow)
  }
  // A line that unfolds and another that folds can leave the day as high as it was: nothing tells of that.
  let frame = 0
  const follow = () => {
    onScroll()
    if (pressed && Date.now() - pressed.at < FOLLOW_MS) frame = requestAnimationFrame(follow)
  }
  const unpress = () => (pressed = null)
  const drag = (e: PointerEvent) => {
    if (pressed && e.buttons && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > DRAG_PX) unpress()
  }
  const look = () => {
    next = undefined
    const now = scroller()
    if (now !== scrolling) {
      scrolling.style.removeProperty('overflow-anchor')
      now.style.setProperty('overflow-anchor', 'none')
      scrolling = now
    }
    scrolled = scrolling.scrollTop
    // Moved with nothing changing height (a phone's keyboard opening, say): it stays where that put it.
    if (pressed?.el.isConnected) pressed.top = pressed.el.getBoundingClientRect().top
    const from = (root ? scrolling.getBoundingClientRect().top : 0) + HEADER_PX
    const to = from + scrolling.clientHeight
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
  // Safari ends a glide when a page sets scrollTop, and a wheel's smooth scroll ends too: the page stopped all of a
  // sudden. So while it's moving, the list itself is shifted instead (`shift`, its margin), and once it's at rest
  // that becomes scrollTop, in one go: nothing on the screen moves.
  let shift = 0
  let shifted: HTMLElement | null = null
  let movedAt = -Infinity
  let touching = false
  let rest: ReturnType<typeof setTimeout> | undefined
  const moving = () => touching || performance.now() - movedAt < REST_MS
  /** What all the elements are in. */
  const list = () => {
    let up = els.keys().next().value?.parentElement ?? null
    while (up && ![...els.keys()].every((el) => up!.contains(el))) up = up.parentElement
    return up
  }
  const move = (off: number) => {
    if (pressed || !moving()) return void (scroller().scrollTop += off)
    shifted ??= list()
    if (!shifted) return
    shift += off
    shifted.style.marginTop = `${-shift}px`
    settleSoon()
  }
  const settle = () => {
    clearTimeout(rest)
    if (!shifted) return
    const by = shift
    shifted.style.removeProperty('margin-top')
    shifted = null
    shift = 0
    scroller().scrollTop += by
    look()
  }
  const settleSoon = () => {
    clearTimeout(rest)
    if (shifted) rest = setTimeout(() => (moving() ? settleSoon() : settle()), REST_MS)
  }
  const touch = (e: TouchEvent) => {
    touching = e.touches.length > 0
    settleSoon()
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
    if (pressed && Date.now() - pressed.at > PRESS_MS) unpress()
    // The one being written in sees to it itself, by the first line on the screen: not when a line in it was pressed.
    if (landed && (pressed ? changed.length || !by : changed.some((el) => !el.contains(document.activeElement)))) {
      const line = (pressed?.el.isConnected ? pressed : null) ?? lines.find((l) => l.el.isConnected && l.el.textContent === l.words) ?? next
      const off = line ? line.el.getBoundingClientRect().top - (line.top - (pressed ? 0 : by)) : 0
      if (Math.abs(off) >= 1) move(off)
    }
    look()
  }
  // A height can have changed just before a scroll is told of, or be told of by itself. By itself, any scroll is
  // the browser's own doing: a box that got shorter near its end.
  const onScroll = () => keep(scroller() === scrolling ? scrolling.scrollTop - scrolled : 0)
  const onScrolled = () => {
    movedAt = performance.now()
    settleSoon()
    onScroll()
  }
  const watch = new ResizeObserver(() => keep(0))
  // Of the window or of the box: both pass here.
  window.addEventListener('scroll', onScrolled, { capture: true, passive: true })
  for (const e of TOUCHES) window.addEventListener(e, touch, { capture: true, passive: true })
  window.addEventListener('pointerdown', press, true)
  window.addEventListener('pointermove', drag, { capture: true, passive: true })
  for (const e of SCROLLS) window.addEventListener(e, unpress, { capture: true, passive: true })
  box.style.setProperty('overflow-anchor', 'none')
  const held: Held = {
    watch,
    els,
    placed: () => {
      for (const el of els.keys()) els.set(el, el.offsetHeight)
      look()
    },
    stop: () => {
      land()
      cancelAnimationFrame(frame)
      settle()
      for (const e of TOUCHES) window.removeEventListener(e, touch, true)
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('pointermove', drag, true)
      for (const e of SCROLLS) window.removeEventListener(e, unpress, true)
      watch.disconnect()
      window.removeEventListener('scroll', onScrolled, true)
      scrolling.style.removeProperty('overflow-anchor')
    },
  }
  holding.set(box, held)
  return held
}
