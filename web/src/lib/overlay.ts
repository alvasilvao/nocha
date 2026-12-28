// Something opened over a page, in its address: a thread over its channel or Threads (/channels/<name>/<id>, /threads/<id>, /catch-up/all/<id>, /agents/<id>), a note in the
// side pane (?side), a Calendar item (?open). One rule for all of them, so Back (lib/page-transition.ts)
// and closing agree:
// - Opening adds a history entry, so Back (the ‹ arrow, the swipe, the browser's) closes it.
//   Opening another one in its place replaces that entry: one Back still closes it. A note opened
//   from inside the side pane stacks instead, so the pane's ‹ steps back to the note before.
// - Closing steps back over every entry opening added, to the page as it was (and where it was
//   scrolled), so history doesn't pile up channel, thread, channel, thread. One that came with the
//   address (a link, a reload of an old tab) has no such entry: closing then just takes it away.
import type { AnyRouter } from '@tanstack/react-router'
import { channelLink, hasThreadAt, withoutThread } from '#/lib/channel-link'

/** History state on an entry with something open over the page: how many entries opening added. */
type OverlayState = { overlay?: number; from?: 'drafts' | 'catch-up' | 'todo'; list?: string; beside?: true }

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The page a thread was opened from, which its ‹ names. */
    from?: 'drafts' | 'catch-up' | 'todo'
    /** A note's page: the list it was opened in full from, which its ‹ names (lib/note-list.ts). */
    list?: string
    /** It was beside the page before this one (Open full), so Exit full goes back there. */
    beside?: true
  }
}

/** How many entries back the page is without what's open over it (0: it came with the address). */
export const overlayDepth = (router: AnyRouter) => (router.history.location.state as OverlayState | undefined)?.overlay ?? 0

/** The page under what's open over it: a thread is over its channel or Threads, though it's in the path. */
const pageOf = (pathname: string) => decodeURIComponent(withoutThread(pathname))

/**
 * Opens `href`, the page with something open over it. `open`: something already is (it's replaced,
 * or with `stack` stacked on). Another page than this one is an ordinary navigation.
 */
export function openOverlay(router: AnyRouter, href: string, { open, stack = false, from }: { open: boolean; stack?: boolean; from?: OverlayState['from'] }) {
  const here = router.history.location
  if (pageOf(new URL(href, 'http://x').pathname) !== pageOf(here.pathname)) return router.history.push(href, { from } satisfies OverlayState)
  from ??= (here.state as OverlayState).from
  const { list, beside } = here.state as OverlayState
  const depth = overlayDepth(router)
  if (open && !stack) router.history.replace(href, { overlay: depth, from, list, beside } satisfies OverlayState)
  else router.history.push(href, { overlay: depth + 1, from, list, beside } satisfies OverlayState)
}

/** Opens a thread over its channel. `from`: the page its ‹ names, when opened from another one. */
export function openThread(router: AnyRouter, channelName: string, postId: number, from?: 'catch-up') {
  const { href } = router.buildLocation({ ...channelLink(channelName, postId), search: {} })
  const here = router.history.location
  openOverlay(router, href, { open: hasThreadAt(here.pathname) || new URLSearchParams(here.search).has('side'), from })
}

/** Opens a page of its own that closes back to this one (closeOverlay): Catch up's or New in notes' cards, from their list. */
export const openOver = (router: AnyRouter, href: string) => router.history.push(href, { overlay: 1 } satisfies OverlayState)

/** Closes what's open over the page: back over the entries opening added, or else to `without` (the page alone). */
export function closeOverlay(router: AnyRouter, without: string) {
  const depth = overlayDepth(router)
  if (depth > 0) router.history.go(-depth)
  else router.history.replace(without, { from: (router.history.location.state as OverlayState).from })
}
