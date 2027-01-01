// Request checks for everything Nocha serves. It trusts this machine; every other
// device signs in with a passkey. These also keep web pages elsewhere from using a
// browser that can reach it.
//
// - Host: only Nocha's own names. Stops DNS rebinding (a site pointing its own name at 127.0.0.1
//   to read and write Nocha as if it were same-origin).
// - Who: this machine always. Any other device, on the tailnet or through Funnel, needs a session (a
//   passkey, made when it was added: server/auth.server.ts); without one, only the sign-in pages
//   and what they load (OPEN: exact requests, never a prefix), a page (or a file opened by its link) goes to /login, and anything else is 401 (lib/signed-out.ts).
// - Server functions: TanStack's CSRF check (Sec-Fetch-Site / Origin must be Nocha). It's the
//   default when there is no start.ts, so it has to be listed here now that there is one.
// - Any other write (POST /api/post, /api/voice/*): refused when the browser says it came from
//   another site. Requests without those headers (bin/post, curl) aren't from a browser and pass.
// - Pages and data: compressed (br or gzip).
// - Every answer: no framing by other sites, no Referer to them, a CSP (SECURITY_HEADERS).
import { SPACE, wrongSpace } from '#/lib/space'
import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { compressed, timed } from '#/server/compress.server'
import { sessionCookie, sessionOf } from '#/server/auth.server'
import { goesToLogin, isAllowedHost, isCrossSite, isOpen, isStatic, isThisComputer, newNonce, securityHeadersFor } from '#/server/request-checks.server'
import { SIGNED_OUT } from '#/lib/signed-out'
import { serverFetch } from '#/lib/server-fetch'
import { watchAccess } from '#/server/access.server'

const hostCheck = createMiddleware().server(({ request, pathname, next }) => {
  // The shipped Tailscale signed in (however it was): Nocha served at its address.
  // Started by the first request: this file is the client's too, where none of that runs.
  watchAccess()
  if (!isAllowedHost(request.headers.get('host'))) return new Response('Unknown host', { status: 421 })
  if (isThisComputer(request)) return next()
  const cookie = request.headers.get('cookie')
  const session = sessionOf(cookie)
  if (session) {
    // Its expiry moved on: the cookie's too.
    if (session.refresh) setResponseHeader('set-cookie', sessionCookie(session.token))
    return next()
  }
  if (isOpen(request.method, pathname)) return next()
  if (isStatic(pathname)) return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store' } })
  if (goesToLogin(request, pathname)) {
    const next = pathname + new URL(request.url).search
    return new Response(null, { status: 302, headers: { location: `/login?next=${encodeURIComponent(next)}`, 'cache-control': 'no-store' } })
  }
  return new Response(SIGNED_OUT, { status: 401, headers: { 'content-type': 'text/plain', 'x-nocha-signed-out': '1', 'cache-control': 'no-store' } })
})

const crossSiteWrites = createMiddleware().server(({ request, next }) => {
  const safe = request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS'
  if (!safe && isCrossSite(request)) return new Response('Forbidden', { status: 403 })
  if (wrongSpace(request, SPACE)) {
    return new Response('Space changed', { status: 409, headers: { 'x-nocha-space': SPACE, 'cache-control': 'no-store' } })
  }
  if (SPACE) setResponseHeader('x-nocha-space', SPACE)
  return next()
})

// Set before the handler runs: TanStack builds the answer's headers from these (changing the returned
// Response afterwards is lost).
// A page's inline scripts run only with its nonce (passed on to the router: router.tsx).
const securityHeaders = createMiddleware().server(({ pathname, next }) => {
  const nonce = newNonce()
  for (const [name, value] of securityHeadersFor(pathname, nonce)) setResponseHeader(name, value)
  return next({ context: { nonce } })
})

// Pages and data compressed, and saying how long they took here (server/compress.server.ts).
const compress = createMiddleware().server(async ({ request, next }) => {
  const t0 = performance.now()
  const result = await next()
  return timed(compressed(request, result.response), performance.now() - t0)
})

const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' })

export const startInstance = createStart(() => ({
  requestMiddleware: [compress, securityHeaders, hostCheck, crossSiteWrites, csrf],
  // In the browser: how the page calls Nocha.
  serverFns: { fetch: serverFetch },
}))
