// A page opens at its top, whatever page was left and however far down. Its panes scroll, not the window,
// which is all the router resets by itself. Back to a page keeps its place, and so does a page loaded
// again, changed in its search, or whose address is rewritten in place (a renamed note).
import { useRouterState } from '@tanstack/react-router'
import type { AnyRouter } from '@tanstack/react-router'
import { pagePath } from '#/lib/calendar-link'
import { channelAt, withoutThread } from '#/lib/channel-link'
import { isNarrow, isWide } from '#/lib/viewport'

const scroller = (id: string) => document.querySelector(`[data-scroll-restoration-id="${id}"]`)

// Wide, a thread opens beside its channel or the Threads list, which stays where it was: the same page.
// So is the calendar on another day or view.
const pageOf = (pathname: string) => (isWide() ? withoutThread(pagePath(pathname)) : pagePath(pathname))

const isNote = (pathname: string) => pathname.startsWith('/notes/')

// A renamed note's address, and the one its pane was made for.
const renamed = new Map<string, string>()

/**
 * The pane's React key: another page gets a new pane. Moving the old one to its top isn't enough: a scroll
 * still coasting (a trackpad's, a wheel's, a finger's flick) goes on in the element it began in, and would
 * take the next page down with it. The same pane stays where the page keeps its own state: a thread opened
 * over its channel or list, a renamed note, one folder or Settings section to the next.
 */
export function paneKey(pathname: string, routeId: string) {
  if (isNote(pathname)) return renamed.get(pathname) ?? pathname
  if (withoutThread(pathname) === '/agents') return '/agents' // a thread there is a route of its own
  return channelAt(pathname) === null ? routeId : withoutThread(pathname)
}

/** paneKey of the page on screen, changing in the same render as the page (as useShownPathname). */
export const usePaneKey = () =>
  useRouterState({
    select: (s) => {
      const shown = s.matches.at(-1)
      return shown ? paneKey(shown.pathname, shown.routeId) : ''
    },
  })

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
    if (rewritten) renamed.set(toLocation.pathname, paneKey(fromLocation.pathname, ''))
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
