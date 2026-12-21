// Request checks for everything Nocha serves. Nocha has no login: it trusts whoever can reach it
// (this machine, the tailnet). These keep web pages elsewhere from using a browser that can.
//
// - Host: only Nocha's own names. Stops DNS rebinding (a site pointing its own name at 127.0.0.1
//   to read and write Nocha as if it were same-origin).
// - Who: with nocha.toml `tailscale_users`, only those Tailscale logins from the tailnet (others on a
//   shared tailnet get 403); this machine always.
// - Server functions: TanStack's CSRF check (Sec-Fetch-Site / Origin must be Nocha). It's the
//   default when there is no start.ts, so it has to be listed here now that there is one.
// - Any other write (POST /api/post, /api/voice/*): refused when the browser says it came from
//   another site. Requests without those headers (bin/post, curl) aren't from a browser and pass.
// - Pages and data: compressed (br or gzip).
// - Every answer: no framing by other sites, no Referer to them, a CSP (SECURITY_HEADERS).
import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { compressed } from '#/server/compress.server'
import { isAllowedCaller, isAllowedHost, isCrossSite, newNonce, securityHeadersFor } from '#/server/request-checks.server'

const hostCheck = createMiddleware().server(({ request, next }) => {
  if (!isAllowedHost(request.headers.get('host'))) return new Response('Unknown host', { status: 421 })
  if (!isAllowedCaller(request))
    return new Response('This Nocha is someone else\'s: your Tailscale login isn\'t allowed in (nocha.toml tailscale_users)', {
      status: 403,
    })
  return next()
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
