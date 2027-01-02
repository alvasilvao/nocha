import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import type { RefObject } from 'react'
import { goTab, tabIndex, tabPaths } from '#/lib/page-transition'
import { SWIPE_EASE, TAB_EDGE_PX, followTouch, keepsDrag, reset, selectingText, shownPath, trackSpeed } from '#/lib/swipe'
import { isNarrow, isStandalone } from '#/lib/viewport'

const EDGE_PX = 24 // in a Safari tab the edges are Safari's own back and forward swipes
const LOCK_PX = 10 // how far the finger moves before the drag decides between tabs and scrolling
const COMMIT = 0.3 // of the screen's width, or a quick flick
const FLICK_PX_PER_MS = 0.4

/**
 * Phone: on a tab page (Home, Journal, Projects, Calendar, To-do, Read later, Search), drag sideways to move to the tab
 * beside it, in the tab bar's order (Settings → Appearance). The page follows the finger, and the tab beside it comes in
 * with it, as the edge swipe back shows the list under a page: a copy of that tab as it was last
 * left (taken as it was left; inert), which the real page replaces as it opens. Let go past a third
 * of the screen, or flick, and both carry on into place; otherwise they spring back. A tab not
 * opened yet has no copy: then the next tab slides in after the finger lets go (styles.css,
 * tab-next / tab-prev). Past the first or last tab the page only gives a little and springs back.
 *
 * `home` is the side panel (shown on Home), `page` the pane (shown on the other tabs): whichever is on screen moves.
 *
 * The drag has to be clearly sideways, and it doesn't start in a text field, on something that
 * scrolls sideways, or on what has a swipe of its own (a channel row, the +: data-no-swipe; the
 * calendar's days, data-period-swipe, except from the very edge of the screen).
 */
export function useTabSwipe(home: RefObject<HTMLElement | null>, page: RefObject<HTMLElement | null>) {
  const router = useRouter()
  useEffect(() => {
    type Drag = { x0: number; y0: number; from: number; on: boolean; dx: number; lastX: number; lastT: number; v: number }
    let drag: Drag | null = null
    let busy = false
    // Home shows the side panel; Calendar, To-do, Read later and Search the pane.
    const moving = (i: number) => (tabPaths()[i] === '/' ? home.current : page.current)

    // Copies of the tabs as last left, and the one shown beside the page while dragging. None of the Journal:
    // it opens at today, not at its top as a copy would show it, so it slides in after the finger lets go.
    const offLeave = router.subscribe('onBeforeNavigate', (e) => {
      const i = e.fromLocation ? tabIndex(e.fromLocation.pathname) : -1
      const el = i >= 0 ? moving(i) : null
      if (el && tabPaths()[i] !== '/channels/journal') copies.set(tabPaths()[i], copyOf(el))
    })
    let beside: { tab: number; box: HTMLElement } | null = null
    const hideBeside = () => {
      beside?.box.remove()
      beside = null
    }
    /** The copy of tab `to` beside tab `from`'s page, `dx` along; false when there's none. */
    const showBeside = (from: number, to: number, dx: number) => {
      const copy = to >= 0 && to < tabPaths().length ? copies.get(tabPaths()[to]) : undefined
      if (!copy) {
        hideBeside()
        return false
      }
      if (beside?.tab !== to) {
        hideBeside()
        beside = { tab: to, box: boxFor(copy) }
      }
      beside.box.style.transform = `translateX(${besideX(from, to, dx)}px)`
      return true
    }
    /** Where the copy of tab `to` sits when tab `from`'s page is `dx` along: just off its edge. */
    const besideX = (from: number, to: number, dx: number) => (to > from ? window.innerWidth : -window.innerWidth) + dx

    const { listen, unlisten } = followTouch(
      (e) => onMove(e),
      () => void onEnd(),
    )

    const onStart = (e: TouchEvent) => {
      if (drag) {
        unlisten()
        if (drag.on) reset(home.current, page.current)
        drag = null
        hideBeside()
      }
      if (busy || e.touches.length !== 1 || !isNarrow()) return
      const from = tabIndex(shownPath(router))
      if (from < 0) return
      const t = e.touches[0]
      if (!isStandalone() && (t.clientX < EDGE_PX || t.clientX > window.innerWidth - EDGE_PX)) return
      if (keepsDrag(e.target, true) || (e.target instanceof Element && e.target.closest('[data-no-swipe]'))) return
      // The calendar's days: a sideways swipe there is the period before or after, but from the edge.
      const atEdge = t.clientX < TAB_EDGE_PX || t.clientX > window.innerWidth - TAB_EDGE_PX
      if (!atEdge && e.target instanceof Element && e.target.closest('[data-period-swipe]')) return
      drag = { x0: t.clientX, y0: t.clientY, from, on: false, dx: 0, lastX: t.clientX, lastT: e.timeStamp, v: 0 }
      listen(e.target)
    }
    const onMove = (e: TouchEvent) => {
      const d = drag
      if (!d) return
      const t = e.touches[0]
      const dx = t.clientX - d.x0
      const dy = t.clientY - d.y0
      if (!d.on) {
        // Twice as sideways as vertical, so scrolling a list never turns into changing tabs.
        const sideways = Math.abs(dx) >= 2 * Math.abs(dy)
        if (selectingText() || (!sideways && (Math.abs(dy) > LOCK_PX || Math.abs(dx) > LOCK_PX))) {
          drag = null
          return unlisten()
        }
        if (e.cancelable && sideways && dx !== 0) e.preventDefault()
        if (Math.abs(dx) < LOCK_PX || !sideways) return
        d.on = true
        const el = moving(d.from)
        if (el) el.style.willChange = 'transform'
      }
      if (e.cancelable) e.preventDefault()
      trackSpeed(d, t.clientX, e.timeStamp)
      // No tab that way: the page gives a little, then resists.
      const none = (dx > 0 && d.from === 0) || (dx < 0 && d.from === tabPaths().length - 1)
      d.dx = none ? Math.sign(dx) * Math.min(60, Math.abs(dx) / 4) : dx
      const el = moving(d.from)
      if (el) el.style.transform = `translateX(${d.dx}px)`
      if (none || dx === 0) hideBeside()
      else showBeside(d.from, d.from + (dx < 0 ? 1 : -1), d.dx)
    }
    const onEnd = async () => {
      const d = drag
      drag = null
      unlisten()
      if (!d?.on) return
      const w = window.innerWidth
      const dir = d.dx < 0 ? 1 : -1 // left: the next tab; right: the one before
      const to = d.from + dir
      const fast = Math.abs(d.v) > FLICK_PX_PER_MS && Math.sign(d.v) === Math.sign(d.dx)
      const commit = to >= 0 && to < tabPaths().length && (Math.abs(d.dx) > w * COMMIT || (fast && Math.abs(d.dx) > 20))
      const el = moving(d.from)
      const copy = beside?.tab === to ? beside : null
      // No copy beside it: the new tab slides in from where this one was let go; the layout clears
      // the transform as it swaps the page (Layout in __root.tsx).
      if (commit && !copy) {
        hideBeside()
        return void goTab(router, tabPaths()[to], dir > 0 ? 'next' : 'prev', d.dx)
      }
      busy = true
      const slide = (node: HTMLElement | null | undefined, from: number, x: number) =>
        node?.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${x}px)` }], {
          duration: 220,
          easing: SWIPE_EASE,
          fill: 'forwards',
        }).finished.catch(() => {})
      try {
        if (commit && copy) {
          // Page and copy carry on into place; then the tab opens under the copy, which goes once
          // the real page is drawn.
          await Promise.all([slide(el, d.dx, d.dx < 0 ? -w : w), slide(copy.box, besideX(d.from, to, d.dx), 0)])
          await goTab(router, tabPaths()[to], dir > 0 ? 'next' : 'prev', d.dx, false)?.catch(() => {})
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        } else {
          const back = beside
          await Promise.all([slide(el, d.dx, 0), back && slide(back.box, besideX(d.from, back.tab, d.dx), besideX(d.from, back.tab, 0))])
          reset(el ?? null)
        }
      } finally {
        hideBeside()
        busy = false
      }
    }

    document.addEventListener('touchstart', onStart, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onStart)
      unlisten()
      offLeave()
      hideBeside()
    }
  }, [router, home, page])
}

/** The tabs as last left, by path: what a swipe shows beside the page. Kept for the app's life. */
const copies = new Map<string, HTMLElement>()

/** Things that scroll inside a page (the calendar's hours): their copies keep the place. Not the pane
 *  itself: a tab opens at its top. */
const SCROLLERS = '.overflow-y-auto:not(#pane), .overflow-auto, .overflow-x-auto'

/** A still copy of a tab's page as it is now (without what a swipe put on it). */
function copyOf(el: HTMLElement) {
  const copy = el.cloneNode(true) as HTMLElement
  copy.removeAttribute('style')
  copy.querySelector('[data-page-shell]')?.remove() // another page's, on its way over this one
  const from = el.querySelectorAll<HTMLElement>(SCROLLERS)
  const to = copy.querySelectorAll<HTMLElement>(SCROLLERS)
  from.forEach((s, i) => {
    if (s.scrollTop || s.scrollLeft) to[i]?.setAttribute('data-copy-scroll', `${s.scrollTop},${s.scrollLeft}`)
  })
  return copy
}

/**
 * A copy shown over the screen (under the tab bar), as the tab opens at the top: inert and hidden
 * from screen readers, as it's only a picture of the tab.
 */
function boxFor(copy: HTMLElement) {
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.inert = true
  Object.assign(box.style, {
    position: 'fixed',
    inset: '0',
    zIndex: '25',
    overflow: 'hidden',
    background: 'var(--background)',
    pointerEvents: 'none',
    willChange: 'transform',
  })
  const page = copy.cloneNode(true) as HTMLElement
  box.append(page)
  document.body.append(box)
  page.querySelectorAll<HTMLElement>('[data-copy-scroll]').forEach((s) => {
    const [top, left] = (s.dataset.copyScroll ?? '0,0').split(',').map(Number)
    s.scrollTop = top
    s.scrollLeft = left
  })
  return box
}
