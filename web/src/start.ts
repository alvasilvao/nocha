// Request checks for everything Nocha serves. It trusts this machine and your tailnet; anyone else
// (Funnel: the internet) signs in with a passkey. These also keep web pages elsewhere from using a
// browser that can reach it.
//
// - Host: only Nocha's own names. Stops DNS rebinding (a site pointing its own name at 127.0.0.1
//   to read and write Nocha as if it were same-origin).
// - Who: this machine always; from the tailnet, your Tailscale logins (nocha.toml `tailscale_users`,
//   and the shipped Tailscale's owner) or anyone on it when none is set. Anyone else, Funnel's requests
//   included, needs a session (a passkey: server/auth.server.ts); without one, only the sign-in pages
//   and what they load (OPEN), a page goes to /login, and anything else is 401 (lib/signed-out.ts).
// - Server functions: TanStack's CSRF check (Sec-Fetch-Site / Origin must be Nocha). It's the
//   default when there is no start.ts, so it has to be listed here now that there is one.
// - Any other write (POST /api/post, /api/voice/*): refused when the browser says it came from
//   another site. Requests without those headers (bin/post, curl) aren't from a browser and pass.
// - Pages and data: compressed (br or gzip).
// - Every answer: no framing by other sites, no Referer to them, a CSP (SECURITY_HEADERS).
import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { compressed } from '#/server/compress.server'
import { sessionCookie, sessionOf } from '#/server/auth.server'
import { isAllowedCaller, isAllowedHost, isCrossSite, isOpen, newNonce, securityHeadersFor } from '#/server/request-checks.server'
import { SIGNED_OUT } from '#/lib/signed-out'
import { watchAccess } from '#/server/access.server'

const hostCheck = createMiddleware().server(({ request, pathname, next }) => {
  // The shipped Tailscale signed in (however it was): its owner pinned, Nocha served on the tailnet.
  // Started by the first request: this file is the client's too, where none of that runs.
  watchAccess()
  if (!isAllowedHost(request.headers.get('host'))) return new Response('Unknown host', { status: 421 })
  if (isAllowedCaller(request)) return next()
  const cookie = request.headers.get('cookie')
  const session = sessionOf(cookie)
  if (session) {
    // Its expiry moved on: the cookie's too.
    if (session.refresh) setResponseHeader('set-cookie', sessionCookie(session.token))
    return next()
  }
  if (isOpen(pathname)) return next()
  const page = request.method === 'GET' && (request.headers.get('sec-fetch-mode') === 'navigate' || (request.headers.get('accept') ?? '').includes('text/html'))
  if (page && !pathname.startsWith('/_serverFn/') && !pathname.startsWith('/api/')) {
    const next = pathname + new URL(request.url).search
    return new Response(null, { status: 302, headers: { location: `/login?next=${encodeURIComponent(next)}`, 'cache-control': 'no-store' } })
  }
  return new Response(SIGNED_OUT, { status: 401, headers: { 'content-type': 'text/plain', 'x-nocha-signed-out': '1', 'cache-control': 'no-store' } })
})

const crossSiteWrites = createMiddleware().server(({ request, next }) => {
  const safe = request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS'
  if (!safe && isCrossSite(request)) return new Response('Forbidden', { status: 403 })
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

// Pages and data compressed (server/compress.server.ts).
const compress = createMiddleware().server(async ({ request, next }) => {
  const result = await next()
  return compressed(request, result.response)
})

const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === 'serverFn' })

export const startInstance = createStart(() => ({
  requestMiddleware: [compress, securityHeaders, hostCheck, crossSiteWrites, csrf],
}))
