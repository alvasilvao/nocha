// GET /api/health: 200 {"ok": true, …} when Nocha is well, 503 when not (server/health.server.ts).
import { createFileRoute } from '@tanstack/react-router'
import { health } from '#/server/health.server'

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: () => {
        const h = health()
        return Response.json(h, { status: h.ok ? 200 : 503, headers: { 'cache-control': 'no-store' } })
      },
    },
  },
})
