// The Activity page (server/activity.server.ts).
import { createServerFn } from '@tanstack/react-start'
import { activityDay, activityDays, countedSince } from '#/server/activity.server'
import { weeksTo } from '#/lib/activity'
import { isDay, ymd } from '#/lib/dates'

/** A year of days, and one of them whole (today, unless `day` says; never one to come). */
export const getActivity = createServerFn({ method: 'GET' })
  .validator((day: string | undefined) => (typeof day === 'string' && isDay(day) ? day : undefined))
  .handler(async ({ data }) => {
    const today = ymd(new Date())
    const day = data && data <= today ? data : today
    return { today, days: activityDays(weeksTo(today)[0][0], today), since: countedSince(), day: activityDay(day) }
  })
