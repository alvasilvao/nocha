import { useRouterState } from '@tanstack/react-router'
import { pagePath } from '#/lib/calendar-link'

/**
 * A thin bar along the top while a page is on its way (its data still a round trip off on a phone),
 * so a tap shows it was taken. Only while that data loads (not during the slide after it), and only
 * for going somewhere: live refreshes of the page on screen don't show it. It waits 120 ms before
 * appearing, so pages that open at once (already loaded) never flash it. `off`: the page's shell is up
 * (components/PageShell.tsx), which says it already; this is for a thread beside its channel, say.
 */
export function NavProgress({ off }: { off: boolean }) {
  const going = useRouterState({
    select: (s) => s.isLoading && !!s.resolvedLocation && pagePath(s.location.pathname) !== pagePath(s.resolvedLocation.pathname),
  })
  return (
    <div
      aria-hidden
      className="nav-progress pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-50 h-0.5"
      data-going={(going && !off) || undefined}
    >
      <div className="h-full bg-primary" />
    </div>
  )
}
