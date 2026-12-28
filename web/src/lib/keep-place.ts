// Opening or closing something in the side pane (?side), or a thread beside its channel or list, leaves the page
// beside it where it was. It would move twice: the router goes to the address's #anchor (a channel opened at a
// message) on every new history entry, and puts the pane back at its old scrollTop (with a thread open, the list
// scrolls by itself, from 0), though it's another width now, so its text wraps elsewhere. So what was clicked, or
// else what's in the middle of the page, stays at the same height on the screen.
import type { AnyRouter } from '@tanstack/react-router'
import { placed } from '#/hooks/use-near'
import { hasThreadAt, withoutThread } from '#/lib/channel-link'
import { isWide } from '#/lib/viewport'

type Place = { pathname: string; hash: string; search: unknown; state?: { __TSR_index?: number } }
const sideOf = (l: Place) => (l.search as { side?: string }).side

/** The same page, with something else beside it (or nothing any more). */
export const onlySideChanged = (from: Place | undefined, to: Place) =>
  !!from && from.pathname === to.pathname && from.hash === to.hash && sideOf(from) !== sideOf(to)

/**
 * The same channel or list, with a thread opened over it, or closed by going Back. Closed another way it goes to
 * an address that says where to be: at the thread's post.
 */
export const onlyThreadChanged = (from: Place | undefined, to: Place) =>
  !!from &&
  from.pathname !== to.pathname &&
  withoutThread(from.pathname) === withoutThread(to.pathname) &&
  (hasThreadAt(to.pathname) || (to.state?.__TSR_index ?? 0) < (from.state?.__TSR_index ?? 0))

/** What scrolls `el`, up to the pane. */
function scrollerIn(pane: HTMLElement, el: Element) {
  let box = el.parentElement
  while (box && box !== pane && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement
  return box ?? pane
}

/** Call once with the router, in the browser. */
export function keepPlace(router: AnyRouter) {
  let last: Element | null = null
  let clicked: { el: Element; at: number } | null = null
  // The thing to keep in place, then what it's in, should it be drawn anew: where each was.
  let held: { el: Element; top: number }[] = []
  document.addEventListener('click', (e) => (clicked = e.target instanceof Element ? { el: e.target, at: Date.now() } : null), true)

  router.subscribe('onBeforeLoad', ({ fromLocation, toLocation }) => {
    // Loaded again meanwhile (a live update): still on its way there.
    if (fromLocation?.href === toLocation.href) return
    held = []
    const thread = onlyThreadChanged(fromLocation, toLocation)
    if (!thread && !onlySideChanged(fromLocation, toLocation)) return
    // (To a thread, the anchor is a reply's in it, which it goes to by itself.)
    toLocation.state.__hashScrollIntoViewOptions = false
    const pane = document.getElementById('pane')
    if (!pane || !isWide()) return
    const box = pane.getBoundingClientRect()
    // (Not in the thread: it goes with it.)
    const mine = clicked && Date.now() - clicked.at < 1000 && pane.contains(clicked.el) && !clicked.el.closest('[data-swipe-close]') ? clicked.el : null
    // Closing: what it was opened from, if it's still in view.
    const seen = (el: Element | null) => {
      const r = el?.isConnected && pane.contains(el) ? el.getBoundingClientRect() : null
      return r && r.bottom > box.top && r.top < box.bottom ? el : null
    }
    last = mine ?? seen(last)
    for (let el = last ?? document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); el && el !== pane && pane.contains(el); el = el.parentElement)
      held.push({ el, top: el.getBoundingClientRect().top })
  })
  // After the router has put the pane where it thinks it goes (it subscribed first).
  router.subscribe('onRendered', () => {
    const kept = held.find((h) => h.el.isConnected)
    held = []
    const pane = document.getElementById('pane')
    if (!kept || !pane) return
    scrollerIn(pane, kept.el).scrollTop += kept.el.getBoundingClientRect().top - kept.top
    placed()
  })
}
