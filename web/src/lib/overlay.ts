// Something opened over a page, in its address: a thread over its channel (?thread), a note in the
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
type OverlayState = { overlay?: number }

/** How many entries back the page is without what's open over it (0: it came with the address). */
export const overlayDepth = (router: AnyRouter) => (router.history.location.state as OverlayState | undefined)?.overlay ?? 0

const pathOf = (href: string) => decodeURIComponent(new URL(href, 'http://x').pathname)

/**
 * Opens `href`, the page with something open over it. `open`: something already is (it's replaced,
 * or with `stack` stacked on). Another page than this one is an ordinary navigation.
 */
export function openOverlay(router: AnyRouter, href: string, { open, stack = false }: { open: boolean; stack?: boolean }) {
  const here = router.history.location
  if (pathOf(href) !== decodeURIComponent(here.pathname)) return router.history.push(href)
  const depth = overlayDepth(router)
  if (open && !stack) router.history.replace(href, { overlay: depth } satisfies OverlayState)
  else router.history.push(href, { overlay: depth + 1 } satisfies OverlayState)
}

/** Opens a thread over its channel. `from`: the page its ‹ names, when opened from another one. */
export function openThread(router: AnyRouter, channelName: string, postId: number, from?: 'catch-up') {
  const { href } = router.buildLocation({ to: '/c/$channel', params: { channel: channelName }, search: { thread: postId, from } })
  const here = new URLSearchParams(router.history.location.search)
  openOverlay(router, href, { open: here.has('thread') || here.has('side') })
}

/** Closes what's open over the page: back over the entries opening added, or else to `without` (the page alone). */
export function closeOverlay(router: AnyRouter, without: string) {
  const depth = overlayDepth(router)
  if (depth > 0) router.history.go(-depth)
  else router.history.replace(without)
}
