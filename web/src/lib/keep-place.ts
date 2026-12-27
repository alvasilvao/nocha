// Opening or closing something in the side pane (?side) leaves the page beside it where it was. It would move twice:
// the router goes to the address's #anchor (a channel opened at a message) on every new history entry, and puts the pane
// back at its old scrollTop, though it's another width now, so its text wraps elsewhere. So what was clicked, or
// else what's in the middle of the page, stays at the same height on the screen.
import type { AnyRouter } from '@tanstack/react-router'
import { isWide } from '#/lib/viewport'

type Place = { pathname: string; hash: string; search: unknown }
const sideOf = (l: Place) => (l.search as { side?: string }).side

/** The same page, with something else beside it (or nothing any more). */
export const onlySideChanged = (from: Place | undefined, to: Place) =>
  !!from && from.pathname === to.pathname && from.hash === to.hash && sideOf(from) !== sideOf(to)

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
    if (!onlySideChanged(fromLocation, toLocation)) return
    toLocation.state.__hashScrollIntoViewOptions = false
    const pane = document.getElementById('pane')
    if (!pane || !isWide()) return
    const box = pane.getBoundingClientRect()
    const mine = clicked && Date.now() - clicked.at < 1000 && pane.contains(clicked.el) ? clicked.el : null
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
    if (kept && pane) pane.scrollTop += kept.el.getBoundingClientRect().top - kept.top
  })
}
