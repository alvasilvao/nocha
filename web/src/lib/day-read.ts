/**
 * The day being read on a page of days (its boxes with a data-day): the one whose start has gone under the header, '' at
 * a day's start, which says so itself. `startPx`: a day's own line or title, under the header by this much, can't be read
 * any more. Written into the page's first script too (LAND in components/ChannelRoute.tsx), as text: nothing from outside it.
 */
export function dayRead(header: Element, startPx: number): string {
  const under = header.getBoundingClientRect().bottom
  let day = ''
  for (const el of header.parentElement?.querySelectorAll<HTMLElement>('[data-day]') ?? []) {
    const { top } = el.getBoundingClientRect()
    if (top + startPx > under) return top < under + startPx ? '' : day
    day = el.dataset.day ?? ''
  }
  return day
}

/** A day's own line or title: under the header by this much, it can't be read any more. */
export const DAY_START_PX = 36
