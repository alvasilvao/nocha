// Server function for the Schedule page (server/schedule.server.ts). Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { listTimers, timerDetail } from '#/server/schedule.server'

export type { TimerDetail, TimerRow } from '#/server/schedule.server'

/** What runs on a schedule (soonest first, from bin/nocha-runs). */
export const getSchedule = createServerFn({ method: 'GET' }).handler(async () => {
  const timers = await listTimers().catch((e) => ({ error: e instanceof Error ? e.message : String(e) }))
  return { timers, now: Date.now() }
})

/** One scheduled thing's prompt and schedule, loaded when its row is opened. */
export const getTimerDetail = createServerFn({ method: 'GET' })
  .validator((id: string) => String(id))
  .handler(({ data }) => timerDetail(data))
