// When an open page reloads after a live update (routes/__root.tsx). In view: everything, once changes
// pause for a moment. Hidden (another tab, a minimized window): only the side panel, for the unread
// count in the tab's title and on the app's icon, and not often; back in view, the page reloads it all.
//
// Your own action reloads the page as soon as Nocha answers, and Nocha also says something changed:
// a full reload that started after that news already has it, so it isn't done twice.
import type { AnyRouter } from '@tanstack/react-router'

const PAUSE_MS = 300
export const HIDDEN_MS = 30_000

/** Which of a page's data a full reload is for. Not /agents: it asks bin/nocha-runs for every run and
 *  its log on each load, and reloads itself every minute. */
export const notAgents = (m: { routeId: string }) => m.routeId !== '/agents'

/** When the last full reload of `router`'s data started (performance.now()), by anyone. */
export function trackReloads(router: AnyRouter) {
  let at = -1
  const invalidate = router.invalidate
  router.invalidate = ((opts) => {
    if (!opts?.filter || opts.filter === notAgents) at = performance.now()
    return invalidate(opts)
  }) as typeof invalidate
  return {
    reloadedAt: () => at,
    stop: () => void (router.invalidate = invalidate),
  }
}

export function liveRefresh(o: { all: () => void; sidebar: () => void; hidden: () => boolean; reloadedAt?: () => number }) {
  let soon: ReturnType<typeof setTimeout> | undefined
  let later: ReturnType<typeof setTimeout> | undefined
  // When the last news came; asked: a reload is wanted whatever has happened since (back in view).
  let newsAt = 0
  let asked = false
  const soonAll = () => {
    clearTimeout(soon)
    clearTimeout(later)
    later = undefined
    soon = setTimeout(() => {
      const had = !asked && (o.reloadedAt?.() ?? -1) > newsAt
      asked = false
      if (!had) o.all()
    }, PAUSE_MS)
  }
  /** Everything, in a moment. */
  const refresh = () => {
    asked = true
    soonAll()
  }
  return {
    refresh,
    /** Something changed on the server. */
    changed() {
      newsAt = performance.now()
      if (!o.hidden()) return soonAll()
      later ??= setTimeout(() => {
        later = undefined
        o.sidebar()
      }, HIDDEN_MS)
    },
    stop() {
      clearTimeout(soon)
      clearTimeout(later)
      asked = false
    },
  }
}
