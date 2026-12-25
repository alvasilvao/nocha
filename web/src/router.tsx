import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { getGlobalStartContext } from '@tanstack/react-start'
import { routeTree } from './routeTree.gen'
import { pageTransition } from './lib/page-transition'
import { pagePath } from './lib/calendar-link'
import { withoutThread } from './lib/channel-link'
import { isNarrow, isWide } from './lib/viewport'
import { keepLoaded } from './lib/keep-loaded'
import { RouteError } from './components/RouteError'

export function getRouter() {
  // Whether the navigation under way goes to another page. Not a reload, a change of the search, or
  // an address rewritten in place (a renamed note).
  let newPage = false

  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    // A page opens at its top. Its panes scroll, not the window, which is all the router resets.
    // Back to a page keeps its place. A computer's side panel stays put from page to page.
    scrollToTopSelectors: [
      () => (isNarrow() || newPage ? scroller('pane') : null),
      () => (isNarrow() ? scroller('home') : null),
    ],
    defaultPreload: 'intent',
    // What a touch (or an unread channel in view) preloaded is used for 30 s. Live updates
    // (__root.tsx) invalidate preloads too, so it's never older than the last change.
    defaultPreloadStaleTime: 30_000,
    // Phone: pages slide in and out (lib/page-transition.ts).
    defaultViewTransition: pageTransition,
    // A page that can't load (offline and not kept on this device, say) says so in its place.
    defaultErrorComponent: RouteError,
    // On the server: the page's CSP nonce (start.ts), on every script and style TanStack writes.
    ssr: { nonce: serverNonce() },
  })

  // The router goes to the address's #anchor each time it renders, a reload of the same page
  // (router.invalidate: live updates, a button's change) included: the page would jump back to it.
  router.subscribe('onBeforeLoad', ({ fromLocation, toLocation }) => {
    const reload = fromLocation?.href === toLocation.href && fromLocation.state.__TSR_key === toLocation.state.__TSR_key
    if (reload) toLocation.state.__hashScrollIntoViewOptions = false
    newPage =
      !!fromLocation &&
      fromLocation.state.__TSR_index !== toLocation.state.__TSR_index &&
      pageOf(fromLocation.pathname) !== pageOf(toLocation.pathname)
  })

  // Loading a page again with Nocha not answering leaves it as it was.
  if (typeof window !== 'undefined') keepLoaded(router)

  return router
}

const scroller = (id: string) => document.querySelector(`[data-scroll-restoration-id="${id}"]`)

// Wide, a thread opens beside its channel or the Threads list, which stays where it was: the same page.
// So is the calendar on another day or view.
const pageOf = (pathname: string) => (isWide() ? withoutThread(pagePath(pathname)) : pagePath(pathname))

function serverNonce(): string | undefined {
  if (typeof window !== 'undefined') return undefined
  try {
    const nonce = (getGlobalStartContext() as { nonce?: unknown } | undefined)?.nonce
    return typeof nonce === 'string' ? nonce : undefined
  } catch {
    return undefined
  }
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
