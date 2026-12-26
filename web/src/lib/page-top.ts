// A page opens at its top, whatever page was left and however far down. Its panes scroll, not the window,
// which is all the router resets by itself. Back to a page keeps its place, and so does a page loaded
// again, changed in its search, or whose address is rewritten in place (a renamed note).
import type { AnyRouter } from '@tanstack/react-router'
import { pagePath } from '#/lib/calendar-link'
import { withoutThread } from '#/lib/channel-link'
import { isNarrow, isWide } from '#/lib/viewport'

const scroller = (id: string) => document.querySelector(`[data-scroll-restoration-id="${id}"]`)

// Wide, a thread opens beside its channel or the Threads list, which stays where it was: the same page.
// So is the calendar on another day or view.
const pageOf = (pathname: string) => (isWide() ? withoutThread(pagePath(pathname)) : pagePath(pathname))

const isNote = (pathname: string) => pathname.startsWith('/notes/')

// Whether the navigation under way goes to another page. One page at a time is on screen, so one for the app.
let newPage = false

/** The router's scrollToTopSelectors. A computer's side panel stays put from page to page. */
export const scrollToTop = [
  () => (isNarrow() || newPage ? scroller('pane') : null),
  () => (isNarrow() ? scroller('home') : null),
]

/** Call once with the router, in the browser: tells scrollToTop which navigations open another page. */
export function openAtTop(router: AnyRouter) {
  // Whether history has moved since the page on screen was shown. Not told by the entries' positions: Back
  // and then a link, before Back has loaded, ends at the position it started from.
  let moved = false
  router.history.subscribe(({ action }: { action: { type: string } }) => {
    if (action.type !== 'REPLACE') moved = true
  })
  router.subscribe('onBeforeLoad', ({ fromLocation, toLocation }) => {
    const rewritten = !moved && !!fromLocation && isNote(fromLocation.pathname) && isNote(toLocation.pathname)
    newPage = !!fromLocation && !rewritten && pageOf(fromLocation.pathname) !== pageOf(toLocation.pathname)
  })
  router.subscribe('onResolved', ({ toLocation }) => {
    moved = false
    // To an #anchor the router leaves the pane to the anchor, which may not be there (a heading since
    // renamed, a job deleted): the top, then. The new page is drawn, and the router places it next, on
    // 'onRendered': Back's place still wins, as does a page that finds its own (a channel's message).
    if (newPage && toLocation.hash && !document.getElementById(toLocation.hash)) scroller('pane')?.scrollTo(0, 0)
  })
}
