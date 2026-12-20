// POST /api/notifications: a push was tapped (public/sw.js), so the notification it came with is
// read (server/notifications.server.ts). Body: {"read": <id>}. Like /api/perf: small, and start.ts
// refuses it from a browser on another site.
import { createFileRoute } from '@tanstack/react-router'
import { HttpError, errorResponse, readJson } from '#/server/http.server'
import { setNotificationsRead } from '#/server/notifications.server'

export const Route = createFileRoute('/api/notifications')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await readJson(request, 1_000)) as { read?: unknown } | null
          const id = Number(body?.read)
          if (!Number.isSafeInteger(id)) throw new HttpError('read: a notification id', 400)
          setNotificationsRead([id])
        } catch (e) {
          return errorResponse(e, 'notifications', 400)
        }
        return new Response(null, { status: 204 })
      },
    },
  },
})
