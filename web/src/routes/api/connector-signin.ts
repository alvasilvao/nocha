// GET /api/connector-signin: back from a service's own page after Connect (server/connectors.server.ts). Under /api/, so
// the service worker leaves it alone; someone not signed in to Nocha here goes through /login first (request-checks.server.ts).
import { createFileRoute } from '@tanstack/react-router'
import { finishSignIn } from '#/server/connectors.server'

export const Route = createFileRoute('/api/connector-signin')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        await finishSignIn(new URL(request.url).searchParams)
        return new Response(null, { status: 302, headers: { location: '/settings/connectors#back', 'cache-control': 'no-store' } })
      },
    },
  },
})
