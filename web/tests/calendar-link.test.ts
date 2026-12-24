// The calendar's address (lib/calendar-link.ts), and reading it back.
import { expect, it } from 'vitest'
import { calendarHref, calendarLink, calendarPlace, pagePath } from '#/lib/calendar-link'

it('is /calendar/<view>/<day>, either left out', () => {
  expect(calendarHref({})).toBe('/calendar')
  expect(calendarHref({ view: 'week' })).toBe('/calendar/week')
  expect(calendarHref({ view: 'day', date: '2026-12-24' }, 't:Daily/2026-12-24:2')).toBe('/calendar/day/2026-12-24?open=t%3ADaily%2F2026-12-24%3A2')
  expect(calendarHref({ date: '2026-12-24' })).toBe('/calendar/2026-12-24')
})

it('reads back to the view and the day', () => {
  for (const p of [{}, { view: 'month' }, { date: '2026-12-24' }, { view: '3day', date: '2026-12-24' }] as const)
    expect(calendarPlace(calendarLink(p).params)).toEqual({ view: undefined, date: undefined, ...p })
  expect(calendarPlace({ view: 'nonsense', date: 'soon' })).toEqual({ view: undefined, date: undefined })
})

it('is one page, whatever it shows', () => {
  for (const p of ['/calendar', '/calendar/week', '/calendar/day/2026-12-24']) expect(pagePath(p)).toBe('/calendar')
  expect(pagePath('/channels/calendar')).toBe('/channels/calendar')
})
