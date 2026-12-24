// GET /api/calendar-today: today's events for a job's run (lib/nocha_client.py calendar_today, only for a
// job with `calendar = true`): times, titles and links into /calendar.
import { createFileRoute } from '@tanstack/react-router'
import { errorResponse } from '#/server/http.server'
import { todayForRuns } from '#/server/outside-calendars.server'

export const Route = createFileRoute('/api/calendar-today')({
  server: {
    handlers: {
      GET: async () => {
        try {
          return Response.json(await todayForRuns())
        } catch (e) {
          return errorResponse(e, 'calendar-today')
        }
      },
    },
  },
})
