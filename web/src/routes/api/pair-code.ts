// POST /api/pair-code → { url, expiresAt, anywhere }: a one-time link that adds a device (server/auth.server.ts).
// Only for someone already in (src/start.ts): bin/nocha pair calls it from this machine.
import { createFileRoute } from '@tanstack/react-router'
import { pairLink } from '#/server/access.server'
import { errorResponse } from '#/server/http.server'

export const Route = createFileRoute('/api/pair-code')({
  server: {
    handlers: {
      POST: () => {
        try {
          return Response.json(pairLink(), { headers: { 'cache-control': 'no-store' } })
        } catch (e) {
          return errorResponse(e, 'pair-code')
        }
      },
    },
  },
})
