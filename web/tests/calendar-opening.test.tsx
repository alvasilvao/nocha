// @vitest-environment happy-dom
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { getCalendar } from '#/functions/calendar'
import { Route } from '#/routes/calendar.{-$view}.{-$date}'

vi.mock('#/functions/calendar', () => ({ getCalendar: vi.fn(), moveTodo: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it.each([
  { path: '/calendar', phone: true, saved: undefined, label: '3 days', days: 9 },
  { path: '/calendar', phone: false, saved: undefined, label: 'Week', days: 21 },
  { path: '/calendar/2026-12-24', phone: true, saved: 'day', label: 'Day', days: 3 },
  { path: '/calendar/week/2026-12-24', phone: true, saved: 'day', label: 'Week', days: 21 },
])('opens $path in $label without navigating again', async ({ path, phone, saved, label, days }) => {
  vi.stubGlobal('matchMedia', () => ({ matches: phone }))
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ view: saved }) })
  vi.mocked(getCalendar).mockResolvedValue({ items: [], calendars: [], now: Date.now() })

  const { router, history } = calendarRouter(path)
  const replace = vi.spyOn(history, 'replace')
  render(<RouterProvider router={router} />)
  await screen.findByText(label)
  expect(replace).not.toHaveBeenCalled()
  expect(getCalendar).toHaveBeenCalledTimes(1)
  // One period on screen and one on either side for swiping.
  const { from, to } = vi.mocked(getCalendar).mock.calls[0][0].data
  expect((Date.parse(to) - Date.parse(from)) / 86_400_000 + 1).toBe(days)
})

function calendarRouter(path: string) {
  // Attach the file route to a minimal test router in place of the generated route tree.
  const root = createRootRoute()
  Object.assign(Route.options, { path: '/calendar/{-$view}/{-$date}', getParentRoute: () => root })
  const history = createMemoryHistory({ initialEntries: [path] })
  const router = createRouter({ routeTree: root.addChildren([Route]), history })
  return { router, history }
}

it.each(['/reminders?filter=all#today', '/calendar/week/2026-12-24', null])('closes an event opened from %s', async (origin) => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.mocked(getCalendar).mockResolvedValue({
    items: [{ id: 'meeting', kind: 'event', day: '2026-12-24', title: 'Meeting', time: null }],
    calendars: [],
    now: Date.now(),
  })
  const day = '/calendar/day/2026-12-24'
  const event = day + '?open=meeting'
  const { router, history } = calendarRouter(origin ?? event)
  if (origin) history.push(event)
  render(<RouterProvider router={router} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
  await waitFor(() => expect(history.location.href).toBe(origin ?? day))
  expect(history.canGoBack()).toBe(false)
})
