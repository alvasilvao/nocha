// The calendar's address, the one place that knows it: /calendar (today, in the view last used on the device),
// /calendar/<view>/<day> (/calendar/week/2026-12-24), either left out: /calendar/week is today's,
// /calendar/2026-12-24 that day in the view last used. A thing open on it is ?open=<id>.
import { isView } from '#/lib/calendar'
import type { View } from '#/lib/calendar'
import { isDay } from '#/lib/dates'

type Place = { view?: View; date?: string }

/** The route to it, for a <Link {...}> or navigate({...}). */
export const calendarLink = ({ view, date }: Place = {}) => ({
  to: '/calendar/{-$view}/{-$date}' as const,
  params: { view: view ?? date, date: view && date },
})

/** The same as an address, with a thing open on it. */
export const calendarHref = ({ view, date }: Place, open?: string) =>
  ['/calendar', view, date].filter(Boolean).join('/') + (open ? `?open=${encodeURIComponent(open)}` : '')

/** What an address's parts say; anything that's no view or day is left out. */
export function calendarPlace(params: { view?: string; date?: string }): Place {
  const parts = [params.view, params.date]
  return { view: parts.find(isView), date: parts.find((p): p is string => !!p && isDay(p)) }
}

/** The page a path is of: the calendar's is the same one whatever its view and day; any other path as it is. */
export const pagePath = (pathname: string) => (pathname.startsWith('/calendar/') ? '/calendar' : pathname)
