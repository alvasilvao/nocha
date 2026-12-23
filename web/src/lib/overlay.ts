// Something opened over a page, in its address: a thread over its channel (/c/<name>/<id>), a note in the
// side pane (?side), a Calendar item (?open). One rule for all of them, so Back (lib/page-transition.ts)
// and closing agree:
// - Opening adds a history entry, so Back (the ‹ arrow, the swipe, the browser's) closes it.
//   Opening another one in its place replaces that entry: one Back still closes it. A note opened
//   from inside the side pane stacks instead, so the pane's ‹ steps back to the note before.
// - Closing steps back over every entry opening added, to the page as it was (and where it was
//   scrolled), so history doesn't pile up channel, thread, channel, thread. One that came with the
//   address (a link, a reload of an old tab) has no such entry: closing then just takes it away.
import type { AnyRouter } from '@tanstack/react-router'

/** History state on an entry with something open over the page: how many entries opening added. */
type OverlayState = { overlay?: number; from?: 'drafts' | 'catch-up' }

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The page a thread was opened from, which its ‹ names. */
    from?: 'drafts' | 'catch-up'
  }
}

/** How many entries back the page is without what's open over it (0: it came with the address). */
export const overlayDepth = (router: AnyRouter) => (router.history.location.state as OverlayState | undefined)?.overlay ?? 0

/** The page under what's open over it: a channel's thread is over the channel, though it's in the path. */
const pageOf = (pathname: string) => decodeURIComponent(pathname).replace(/^(\/c\/[^/]+)\/\d+$/, '$1')

/** Whether a thread is open in this address: in a channel's path, or ?thread on Threads. */
export const hasThread = ({ pathname, search }: { pathname: string; search: string }) =>
  /^\/c\/[^/]+\/\d+$/.test(pathname) || new URLSearchParams(search).has('thread')

/**
 * Opens `href`, the page with something open over it. `open`: something already is (it's replaced,
 * or with `stack` stacked on). Another page than this one is an ordinary navigation.
 */
export function openOverlay(router: AnyRouter, href: string, { open, stack = false, from }: { open: boolean; stack?: boolean; from?: OverlayState['from'] }) {
  const here = router.history.location
  if (pageOf(new URL(href, 'http://x').pathname) !== pageOf(here.pathname)) return router.history.push(href, { from } satisfies OverlayState)
  from ??= (here.state as OverlayState).from
  const depth = overlayDepth(router)
  if (open && !stack) router.history.replace(href, { overlay: depth, from } satisfies OverlayState)
  else router.history.push(href, { overlay: depth + 1, from } satisfies OverlayState)
}

/** Opens a thread over its channel. `from`: the page its ‹ names, when opened from another one. */
export function openThread(router: AnyRouter, channelName: string, postId: number, from?: 'catch-up') {
  const { href } = router.buildLocation({ to: '/c/$channel/{-$thread}', params: { channel: channelName, thread: String(postId) }, search: {} })
  const here = router.history.location
  openOverlay(router, href, { open: hasThread(here) || new URLSearchParams(here.search).has('side'), from })
}

/** Closes what's open over the page: back over the entries opening added, or else to `without` (the page alone). */
export function closeOverlay(router: AnyRouter, without: string) {
  const depth = overlayDepth(router)
  if (depth > 0) router.history.go(-depth)
  else router.history.replace(without, { from: (router.history.location.state as OverlayState).from })
}
