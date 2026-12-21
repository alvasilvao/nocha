// Signing in with passkeys (server/auth.server.ts); open to anyone, like /login and /pair (src/start.ts).
//   GET  /api/auth/client.js         the pages' script
//   POST /api/auth/register-options  { code } → the options for making a passkey (the pairing code must be good)
//   POST /api/auth/register          { code, name, response } → the passkey kept, a session cookie
//   POST /api/auth/login-options     → the options for signing in
//   POST /api/auth/login             { response } → a session cookie
//   POST /api/auth/logout            → this device's session ended
// Tries are limited per address (X-Forwarded-For, which tailscale serve sets) and in all.
import { createFileRoute } from '@tanstack/react-router'
import { CLIENT_JS } from '#/server/auth-pages.server'
import {
  AuthError,
  clearCookie,
  endSession,
  login,
  loginOptions,
  mayTry,
  register,
  registrationOptions,
  sessionCookie,
  siteOf,
} from '#/server/auth.server'
import { sayAdded } from '#/server/access.server'
import { HttpError, errorResponse, readJson } from '#/server/http.server'

const MAX_BYTES = 64 * 1024

type Body = { code?: unknown; name?: unknown; response?: unknown }

export const Route = createFileRoute('/api/auth/$action')({
  server: {
    handlers: {
      GET: ({ params }) =>
        params.action === 'client.js'
          ? new Response(CLIENT_JS, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } })
          : new Response('Not found', { status: 404 }),
      POST: async ({ request, params }) => {
        const json = (v: unknown, cookie?: string) =>
          Response.json(v, { headers: { 'cache-control': 'no-store', ...(cookie ? { 'set-cookie': cookie } : {}) } })
        try {
          if (params.action === 'logout') {
            endSession(request.headers.get('cookie'))
            return json({ ok: true }, clearCookie())
          }
          const address = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'here'
          if (!mayTry(address)) throw new HttpError('Too many tries: wait a minute', 429)
          const site = siteOf(request.headers.get('host') ?? '')
          if (!site) throw new HttpError('Passkeys work at Nocha’s tailnet address (https://….ts.net), not this one', 400)
          const body = ((await readJson(request, MAX_BYTES)) ?? {}) as Body
          const code = String(body.code ?? '')
          switch (params.action) {
            case 'register-options':
              return json(await registrationOptions(site, code))
            case 'register': {
              const token = await register(site, code, body.response as never, String(body.name ?? ''))
              sayAdded(String(body.name ?? ''))
              return json({ ok: true }, sessionCookie(token))
            }
            case 'login-options':
              return json(await loginOptions(site))
            case 'login':
              return json({ ok: true }, sessionCookie(await login(site, body.response as never)))
          }
          return Response.json({ error: 'Not found' }, { status: 404 })
        } catch (e) {
          if (e instanceof AuthError) return Response.json({ error: e.message }, { status: 400 })
          return errorResponse(e, 'auth')
        }
      },
    },
  },
})
