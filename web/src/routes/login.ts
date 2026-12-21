// GET /login: signing in with a passkey, for someone outside (Funnel) who isn't yet (server/auth.server.ts).
// Already in (this machine, the tailnet, a session): on to where they were going.
import { createFileRoute } from '@tanstack/react-router'
import { loginPage, safeNext } from '#/server/auth-pages.server'
import { sessionOf } from '#/server/auth.server'
import { isAllowedCaller } from '#/server/request-checks.server'

export const Route = createFileRoute('/login')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const next = new URL(request.url).searchParams.get('next')
        if (isAllowedCaller(request) || sessionOf(request.headers.get('cookie')))
          return new Response(null, { status: 302, headers: { location: safeNext(next) } })
        return loginPage(next)
      },
    },
  },
})
