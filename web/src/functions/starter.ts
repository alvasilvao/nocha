// Superpower your notes (server/starter.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { startDay, starter } from '#/server/starter.server'
import type { StartSpec } from '#/server/starter.server'

export type { Starter, StarterPart, Started } from '#/server/starter.server'

export const getStarter = createServerFn({ method: 'GET' }).handler(() => starter())

export const startMyDay = createServerFn({ method: 'POST' })
  .validator((d: StartSpec) => ({
    parts: Array.isArray(d?.parts) ? d.parts : [],
    city: String(d?.city ?? '').slice(0, 200),
    topic: String(d?.topic ?? '').slice(0, 60),
    history: d?.history === true,
  }))
  .handler(({ data }) => startDay(data))
