// On a phone, every move to another page slides, as in an iOS navigation stack: the new page comes
// in from the right, and going back slides it away again. A thread and a Settings section are pages
// too. Between two tabs, the slide follows the tab
// bar's order. The router runs each navigation in a view transition with a type; styles.css
// animates those types. Wide screens, live refreshes (router.invalidate) and addresses rewritten in
// place (a redirect, a renamed note) don't animate.
import { useRouterState } from '@tanstack/react-router'
import type { AnyRouter } from '@tanstack/react-router'
import { calendarLink, pagePath } from '#/lib/calendar-link'
import { channelLink } from '#/lib/channel-link'
import { TABS } from '#/lib/settings'
import type { TabPath } from '#/lib/settings'
import { isNarrow, isStandalone, prefersReducedMotion } from '#/lib/viewport'

// The router's own option type (router-core isn't a direct dependency).
type ViewTransitionOptions = Exclude<NonNullable<AnyRouter['options']['defaultViewTransition']>, boolean>

/** The tabs in the tab bar's order (components/NavRail.tsx), as a sideways swipe moves through them
 *  (hooks/use-tab-swipe.ts). Settings sets it (tabOrder); the layout passes it in as it renders. */
let tabOrder: TabPath[] = TABS.map((t) => t.path)
export const tabPaths = (): readonly TabPath[] => tabOrder
export const setTabOrder = (paths: TabPath[]) => {
  if (paths.length !== tabOrder.length || paths.some((p, i) => p !== tabOrder[i])) tabOrder = paths
}
/** The path as a tab's is written: no slash at its end. */
export const tabPath = (pathname: string) => pagePath(pathname).replace(/(.)\/$/, '$1')
/** Which tab `pathname` is, in the current order, or -1 off the tab pages. */
export const tabIndex = (pathname: string) => (tabOrder as readonly string[]).indexOf(tabPath(pathname))
/** One of the bar's own pages. A place taken out of it (Settings → Appearance) is a page like any other, with Back. */
export const isTabPage = (pathname: string) => tabIndex(pathname) >= 0

/** The route to a tab, for a <Link {...}> or navigate({...}). */
export const tabLink = (path: TabPath) => (path === '/calendar' ? calendarLink() : path === '/channels/journal' ? channelLink('journal') : { to: path })

/** Whether a page has Back on a phone: not a tab page, which is a top level. */
export const hasPhoneBack = (pathname: string) => !isTabPage(pathname)

let popped = false
if (typeof window !== 'undefined') window.addEventListener('popstate', () => (popped = true))
// How Nocha itself started the next navigation: the ← arrow slides even when it pops history
// (Safari didn't animate that one), and Nocha's own edge swipe has already moved the page.
// A tab swipe slides sideways instead: 'tab-next' from the right, 'tab-prev' from the left.
let next: 'arrow' | 'swipe' | 'tab-next' | 'tab-prev' | null = null

/** Says how Nocha itself is about to leave what's open over a page (closing a thread). */
export const leavingBy = (by: 'arrow' | 'swipe') => {
  next = by
}

type Place = { pathname: string; search: unknown; state: unknown }
/** A navigation, as the router's events tell it. */
export type PageChange = { fromLocation?: Place; toLocation: Place }
export type SlideType = 'forward' | 'back' | 'tab-next' | 'tab-prev'

// The page's shell has slid in already (lib/page-shell.ts): the page itself takes its place without a slide.
let slid = false
export const slidNow = (yes: boolean) => {
  slid = yes
}

export const pageTransition: ViewTransitionOptions = {
  types: (change) => (slid ? false : slideTypes(change)),
}

/** How a navigation slides, or false when it doesn't. Asked once for each: how it was started is forgotten then. */
export function slideTypes({ fromLocation, toLocation }: PageChange): SlideType[] | false {
  const wasPop = popped
  const by = next
  popped = false
  next = null
  if (!fromLocation || !isNarrow() || prefersReducedMotion() || by === 'swipe') return false
  if (by === 'tab-next' || by === 'tab-prev') return [by]
  // Safari in a tab animates its own swipe-back (a history pop): don't slide a second time then.
  // The Home Screen app has no such gesture, so it slides on pops too.
  if (wasPop && !isStandalone() && by !== 'arrow') return false
  if (pagePath(fromLocation.pathname) === pagePath(toLocation.pathname)) return false
  // How far along the history each is: the same, the entry was rewritten in place.
  const moved = indexOf(toLocation) - indexOf(fromLocation)
  if (!moved && by !== 'arrow') return false
  const fromTab = tabIndex(fromLocation.pathname)
  const toTab = tabIndex(toLocation.pathname)
  if (fromTab >= 0 && toTab >= 0) return [toTab > fromTab ? 'tab-next' : 'tab-prev']
  // Back: the ‹ arrow or an earlier entry, a tab from a page over one.
  return [by === 'arrow' || moved < 0 || toTab >= 0 ? 'back' : 'forward']
}

/**
 * The path of the page on screen: the deepest route match rendered. The layout's list-or-page
 * choice follows this, not useLocation(): the location changes as soon as a navigation starts,
 * before the transition has taken its picture of the old page, while the matches change in the
 * same render as the new page (so a page's own effects, like a channel scrolling to its first
 * unread message, run with the page already shown).
 */
export const useShownPathname = () =>
  // Only the layout matched, whose own path is '/': an address with no page, not Home.
  useRouterState({ select: (s) => (s.matches.length > 1 ? s.matches.at(-1)!.pathname : s.location.pathname) })

// Each history entry Nocha has shown, by its position in the tab's history: its path, so Back can
// tell whether the entry before this one is where it is going, and how far down Home's list was,
// so the edge swipe can show it there underneath.
const shown = new Map<number, { path: string; y: number }>()
const indexOf = (location: { state: unknown }) => (location.state as { __TSR_index?: number }).__TSR_index ?? 0

/** Call once with the router: remembers each history entry as it is shown and left. */
export function trackHistory(router: AnyRouter) {
  const note = () => {
    const at = indexOf(router.history.location)
    shown.set(at, { path: router.history.location.pathname, y: shown.get(at)?.y ?? 0 })
  }
  note()
  const offResolved = router.subscribe('onResolved', note)
  // Still the old page on screen here, so this is how far down it was.
  const offLeave = router.subscribe('onBeforeNavigate', (e) => {
    const entry = e.fromLocation && shown.get(indexOf(e.fromLocation))
    if (entry) entry.y = document.querySelector('[data-home-panel]')?.scrollTop ?? 0
  })
  return () => {
    offResolved()
    offLeave()
  }
}

// Back, the one rule for the ‹ arrow (every width), the edge swipe and the thread's ‹ Threads:
// Nocha page you came from, by stepping back in history (so the browser's own Back and swipe
// agree with it, and history doesn't pile up channel, list, channel, list). With none before it
// in this tab (a link opened from outside, a fresh start), Home.

/** Whether this tab's history has a Nocha page before this one (its position survives a reload). */
export const canStepBack = (router: AnyRouter) => indexOf(router.history.location) > 0

/** The entry Back goes to, when this tab has shown it: its path and how far down Home's list was left. */
export function backEntry(router: AnyRouter) {
  return canStepBack(router) ? shown.get(indexOf(router.history.location) - 1) : undefined
}

/** Whether Back shows Home: nothing to step back to, or the page before is Home. */
export function backIsHome(router: AnyRouter) {
  if (!canStepBack(router)) return true
  const path = backEntry(router)?.path
  return path === '/' || path === ''
}

/** Back, by the rule above. */
export function goBack(router: AnyRouter, by: 'arrow' | 'swipe') {
  next = by
  if (canStepBack(router)) router.history.back()
  else router.navigate({ to: '/' })
}

/**
 * To the tab beside this one, from a sideways swipe let go `dx` px from where it started: the new
 * tab slides in from that side, starting where the dragged page left off (--tab-dx in styles.css).
 * `slide: false` when the swipe has already moved it into place (a copy of the tab dragged in
 * beside the page, hooks/use-tab-swipe.ts): it just opens, as after the edge swipe back.
 */
export function goTab(router: AnyRouter, to: TabPath, dir: 'next' | 'prev', dx: number, slide = true) {
  if (!slide) {
    next = 'swipe'
    return router.navigate(tabLink(to))
  }
  next = dir === 'next' ? 'tab-next' : 'tab-prev'
  const root = document.documentElement
  root.style.setProperty('--tab-dx', `${dx}px`)
  return router.navigate(tabLink(to)).finally(() => setTimeout(() => root.style.removeProperty('--tab-dx'), 400))
}
