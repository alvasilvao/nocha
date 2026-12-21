// A job's prompt and schedule, loaded when its row on the Agents page is opened (server/schedule.server.ts).
// Bodies run on the server only.
import { createServerFn } from '@tanstack/react-start'
import { timerDetail } from '#/server/schedule.server'

export type { TimerDetail } from '#/server/schedule.server'

/** One job's prompt and schedule, loaded when its row is opened. */
export const getTimerDetail = createServerFn({ method: 'GET' })
  .validator((id: string) => String(id))
  .handler(({ data }) => timerDetail(data))
