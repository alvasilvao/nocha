// How tall the page's header is: a note opened beside the page has its own as high (components/PaneTop.tsx).
// Pages draw their own headers, of different heights (a channel's is --pane-header, a note's is
// taller), so it's measured: the first sticky <header> in the page, followed as it resizes and as
// the page changes under it.
import { useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'

/** `pane`: which element `page` is now (lib/page-top.ts paneKey). The height as CSS: a channel's header (--pane-header) until it's been measured, as when rendered on the server. Null: the page has none. */
export function usePageHead(page: RefObject<HTMLElement | null>, on: boolean, pane: string) {
  const [height, setHeight] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = page.current
    if (!on || !el) return
    let head: HTMLElement | null = null
    const measure = () => setHeight(head ? head.getBoundingClientRect().height : 0)
    const resize = new ResizeObserver(measure)
    const find = () => {
      // Still the one on screen: nothing to look for (this runs on every change in the page).
      if (head?.isConnected) return
      if (head) resize.unobserve(head)
      head = [...el.querySelectorAll('header')].find((h) => getComputedStyle(h).position === 'sticky') ?? null
      if (head) resize.observe(head)
      measure()
    }
    find()
    const changes = new MutationObserver(find)
    changes.observe(el, { childList: true, subtree: true })
    return () => {
      resize.disconnect()
      changes.disconnect()
    }
  }, [page, on, pane])
  if (height === 0) return null
  return height === null ? 'var(--pane-header)' : `${height}px`
}
