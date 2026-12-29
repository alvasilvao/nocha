import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { getGlobalStartContext } from '@tanstack/react-start'
import { routeTree } from './routeTree.gen'
import { pageTransition } from './lib/page-transition'
import { landsItself, openAtTop, scrollToTop } from './lib/page-top'
import { keepPlace } from './lib/keep-place'
import { keepLoaded } from './lib/keep-loaded'
import { startPageShell } from './lib/page-shell'
import { startSavedPages } from './lib/saved-pages'
import { NotHere } from './components/PageNotice'
import { RouteError } from './components/RouteError'

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: ({ location }) => !landsItself(location.pathname),
    // A page opens at its top; Back to one keeps its place (lib/page-top.ts).
    scrollToTopSelectors: scrollToTop,
    defaultPreload: 'intent',
    // What a touch (or an unread channel in view) preloaded is used for 30 s. Live updates
    // (__root.tsx) invalidate preloads too, so it's never older than the last change.
    defaultPreloadStaleTime: 30_000,
    // Phone: pages slide in and out (lib/page-transition.ts).
    defaultViewTransition: pageTransition,
    // A page that can't load (offline and not kept on this device, say) says so in its place.
    defaultErrorComponent: RouteError,
    defaultNotFoundComponent: () => <NotHere />,
    // On the server: the page's CSP nonce (start.ts), on every script and style TanStack writes.
    ssr: { nonce: serverNonce() },
  })

  // The router goes to the address's #anchor each time it renders, a reload of the same page
  // (router.invalidate: live updates, a button's change) included: the page would jump back to it.
  router.subscribe('onBeforeLoad', ({ fromLocation, toLocation }) => {
    const reload = fromLocation?.href === toLocation.href && fromLocation.state.__TSR_key === toLocation.state.__TSR_key
    if (reload) toLocation.state.__hashScrollIntoViewOptions = false
  })

  if (typeof window !== 'undefined') {
    openAtTop(router)
    // A page that takes a moment opens as its header and a placeholder.
    startPageShell(router)
    // The page stays where it is when something opens or closes beside it.
    keepPlace(router)
    // A channel or note opened before shows at once, from this device's copy. Before keepLoaded, which
    // gives what it held as if Nocha had answered.
    startSavedPages(router)
    // Loading a page again with Nocha not answering leaves it as it was.
    keepLoaded(router)
  }

  return router
}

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
