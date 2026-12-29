// A page opens at its top, whatever page was left and however far down. Its panes scroll, not the window,
// which is all the router resets by itself. Back to a page keeps its place, and so does a page loaded
// again, changed in its search, or whose address is rewritten in place (a renamed note).
import { useRouterState } from '@tanstack/react-router'
import type { AnyRouter } from '@tanstack/react-router'
import { pagePath } from '#/lib/calendar-link'
import { channelAt, hasThreadAt, withoutThread } from '#/lib/channel-link'
import { isNarrow, isWide } from '#/lib/viewport'

const scroller = (id: string) => document.querySelector(`[data-scroll-restoration-id="${id}"]`)

// Wide, a thread opens beside its channel or the Threads list, which stays where it was: the same page.
// So is the calendar on another day or view.
const pageOf = (pathname: string) => (isWide() ? withoutThread(pagePath(pathname)) : pagePath(pathname))

/** Whether both are the same page, as it's drawn at this width. */
export const samePage = (a: string, b: string) => pageOf(a) === pageOf(b)

const isNote = (pathname: string) => pathname.startsWith('/notes/')

// A renamed note's address, and the one its pane was made for.
const renamed = new Map<string, string>()

/**
 * The pane's React key: another page gets a new pane. Moving the old one to its top isn't enough: a scroll
 * still coasting (a trackpad's, a wheel's, a finger's flick) goes on in the element it began in, and would
 * take the next page down with it. So does one folder, tag or Settings section to the next. The same pane
 * stays for the same page: a thread opened over its channel or list, a renamed note, the calendar's days.
 */
export function paneKey(pathname: string, routeId: string) {
  if (isNote(pathname)) return renamed.get(pathname) ?? pathname
  if (withoutThread(pathname) === '/agents') return '/agents' // a thread there is a route of its own
  if (/^\/(folders|tags|settings)\//.test(pathname)) return pathname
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

/**
 * Phone: Home's list, just hidden behind another page, goes to its top there. Safari gives a box that was
 * hidden its old place back when it shows again, and then takes no scrollTo(0, 0): Home would open as far
 * down as it was left. A hidden box can't be scrolled, so it's shown for the moment that takes (nothing is
 * drawn meanwhile). Back to Home still finds its place: the router noted it as the page was left.
 */
export function homeToTop(home: HTMLElement | null) {
  if (!home || !isNarrow()) return
  home.style.display = 'block'
  home.scrollTop = 0
  home.style.removeProperty('display')
}

// Whether the page the server sent is behind us: its channel has landed by itself, or another page opened.
let started = false

/** The channel on screen is where it opens (ChannelRoute.tsx): from here the router's resets count, and it answers them. */
export const channelLanded = () => void (started = true)

/**
 * Whether the page opening is a channel as the server sent it, which is where it opens already (LAND in
 * components/ChannelRoute.tsx): the router's own resets as the app starts (more than one) would show its top for a moment, before the channel lands again.
 */
export const landsItself = (pathname: string) => !started && channelAt(pathname) !== null && !hasThreadAt(pathname)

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
    if (newPage) started = true
  })
  router.subscribe('onResolved', ({ toLocation }) => {
    moved = false
    // To an #anchor the router leaves the pane to the anchor, which may not be there (a heading since
    // renamed, a job deleted): the top, then. The new page is drawn, and the router places it next, on
    // 'onRendered': Back's place still wins, as does a page that finds its own (a channel's message).
    if (newPage && toLocation.hash && !document.getElementById(toLocation.hash)) scroller('pane')?.scrollTo(0, 0)
  })
}
