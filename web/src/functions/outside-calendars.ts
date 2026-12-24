// Server functions for Settings → Calendar (server/outside-calendars.server.ts). An address goes in and
// never comes back out.
import { createServerFn } from '@tanstack/react-start'
import { addCalendar, listCalendars, refreshCalendar, removeCalendar, renameCalendar } from '#/server/outside-calendars.server'

export type { OutsideCalendar } from '#/server/outside-calendars.server'

export const getCalendars = createServerFn({ method: 'GET' }).handler(() => listCalendars())

export const addOutsideCalendar = createServerFn({ method: 'POST' })
  .validator((d: { url: string; name: string }) => ({ url: String(d.url ?? '').slice(0, 2100), name: String(d.name ?? '').slice(0, 100) }))
  .handler(({ data }) => addCalendar(data.url, data.name))

export const renameOutsideCalendar = createServerFn({ method: 'POST' })
  .validator((d: { id: string; name: string }) => ({ id: String(d.id), name: String(d.name) }))
  .handler(({ data }) => renameCalendar(data.id, data.name))

export const removeOutsideCalendar = createServerFn({ method: 'POST' })
  .validator((id: string) => String(id))
  .handler(({ data }) => removeCalendar(data))

export const refreshOutsideCalendar = createServerFn({ method: 'POST' })
  .validator((id: string) => String(id))
  .handler(({ data }) => refreshCalendar(data))
