// POST /api/pair-code → { url, expiresAt, private }: a one-time link that adds a device (server/auth.server.ts).
// Only for an administrator (src/start.ts): bin/nocha pair calls it from this machine.
import { createFileRoute } from '@tanstack/react-router'
import { pairLink } from '#/server/access.server'
import { canManage } from '#/server/management.server'
import { errorResponse } from '#/server/http.server'

export const Route = createFileRoute('/api/pair-code')({
  server: {
    handlers: {
      POST: ({ request }) => {
        if (!canManage(request)) return new Response('Admin access required', { status: 403 })
        try {
          return Response.json(pairLink(), { headers: { 'cache-control': 'no-store' } })
        } catch (e) {
          return errorResponse(e, 'pair-code')
        }
      },
    },
  },
})
