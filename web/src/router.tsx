import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
import { pageTransition } from './lib/page-transition'
import { RouteError } from './components/RouteError'

export function getRouter() {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
    // What a touch (or an unread channel in view) preloaded is used for 30 s. Live updates
    // (__root.tsx) invalidate preloads too, so it's never older than the last change.
    defaultPreloadStaleTime: 30_000,
    // Phone: pages slide in and out (lib/page-transition.ts).
    defaultViewTransition: pageTransition,
    // A page that can't load (offline and not kept on this device, say) says so in its place.
    defaultErrorComponent: RouteError,
  })

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
