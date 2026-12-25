// A page that was loaded stays when loading it again gets no answer (offline, or Nocha restarting:
// lib/errors.ts isUnavailable): it keeps what it had, in place of an error over the whole page. The
// service worker's copies (public/sw.js) don't cover every case: they are by URL, and a page that
// came whole from the server (the app's start) has no copy of its data. Any other failure still shows.
// The layout does the same for each of its parts itself (routes/__root.tsx). Browser only.
import type { AnyRouter } from '@tanstack/react-router'
import { isUnavailable } from '#/lib/errors'

/** Pages held, the least recently shown dropped first. */
const MAX_HELD = 60

const keyOf = (id: string, params: unknown, deps: unknown) => JSON.stringify([id, params, deps])

export function keepLoaded(router: AnyRouter) {
  const held = new Map<string, unknown>()
  const note = () => {
    for (const m of router.state.matches) {
      if (m.status !== 'success' || m.loaderData === undefined) continue
      const key = keyOf(m.routeId, m.params, m.loaderDeps)
      held.delete(key)
      held.set(key, m.loaderData)
    }
    for (const key of held.keys()) {
      if (held.size <= MAX_HELD) break
      held.delete(key)
    }
  }
  // What's on screen, just before leaving it.
  router.subscribe('onBeforeNavigate', note)
  for (const [id, route] of Object.entries(router.routesById) as [string, AnyRouter['routeTree']][]) {
    const loader = route.options.loader
    if (id === router.routeTree.id || typeof loader !== 'function') continue
    route.options.loader = async (ctx: { params: unknown; deps: unknown }) => {
      try {
        return await loader(ctx)
      } catch (e) {
        if (!isUnavailable(e)) throw e
        note()
        const key = keyOf(id, ctx.params, ctx.deps)
        if (!held.has(key)) throw e
        return held.get(key)
      }
    }
  }
}
