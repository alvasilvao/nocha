// Which hosts and callers Nocha accepts (used by src/start.ts on every request). Server only.
import { bundledName } from './tailscale.server'

/** Host names Nocha answers to (any port): this machine, and NOCHA_HOSTS, comma-separated (an install's
 * nocha.toml `hosts`, e.g. its tailnet name: docker/start passes them). And the name of the Tailscale
 * shipped with it, once it's signed in (tailscale.server.ts). */
const HOSTS = new Set(
  ['127.0.0.1', 'localhost', '[::1]', ...(process.env.NOCHA_HOSTS ?? '').split(',')]
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
)

const hostname = (host: string) => host.toLowerCase().replace(/:\d+$/, '')

export const isAllowedHost = (host: string | null) => {
  if (!host) return false
  const h = hostname(host)
  return HOSTS.has(h) || h === bundledName()
}

/** Headers `tailscale serve` adds to every request it forwards (X-Forwarded-For always; the login ones
 * for a device signed in as a person; Tailscale-Funnel-Request for one from the internet). A program on
 * this machine calling 127.0.0.1 sends none. */
const FORWARDED = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'tailscale-user-login', 'tailscale-headers-info', 'tailscale-funnel-request']

/**
 * Whether the request is let in without signing in (src/start.ts, after the Host check): only one from this
 * computer (a browser here, bin/post: no forwarding headers). Every other device, on the tailnet or through
 * Funnel, was added once and has a passkey (auth.server.ts). Never by the Host header: serve passes on the
 * one the device sent, so a device could say `Host: localhost`.
 * Trusted only because what reaches Nocha is this machine (127.0.0.1) and serve: the shipped Tailscale's
 * over its own compose network, or one of the computer's own.
 */
export const isThisComputer = (request: Request) => !FORWARDED.some((h) => request.headers.has(h))

/** What someone not signed in may ask for (src/start.ts), method and path together: each of these has a
 * handler of its own that answers. Never a prefix, a path alone, or HEAD: what no handler takes falls
 * through to the app, whose page (its 404 too) has the notes in it, any note's text with ?side=. */
const OPEN = new Set([
  'GET /login',
  'GET /pair',
  'GET /manifest.webmanifest',
  'GET /api/auth/client.js',
  'POST /api/auth/register-options',
  'POST /api/auth/register',
  'POST /api/auth/login-options',
  'POST /api/auth/login',
  'POST /api/auth/logout',
])
export const isOpen = (method: string, pathname: string) => OPEN.has(`${method} ${pathname}`)

/** The app's static files (the code, icons: nothing of yours) are open too, but Nitro answers those before
 * src/start.ts. One that gets there doesn't exist: a plain 404 for someone not signed in. */
const STATIC = new Set(['/sw.js', '/offline-assets.json', '/favicon.ico'])
const STATIC_UNDER = ['/assets/', '/icons/', '/brand/']
export const isStatic = (pathname: string) => STATIC.has(pathname) || STATIC_UNDER.some((p) => pathname.startsWith(p))

/** Whether someone not signed in is sent to /login, then back to what they asked for: a page, or a file from
 * the notes opened by its own link (not one inside a page: a picture, a framed PDF). Anything else gets a 401. */
export function goesToLogin(request: Request, pathname: string) {
  if (request.method !== 'GET') return false
  if (request.headers.get('sec-fetch-mode') !== 'navigate' && !(request.headers.get('accept') ?? '').includes('text/html')) return false
  if (pathname.startsWith('/api/file/')) return (request.headers.get('sec-fetch-dest') ?? 'document') === 'document'
  if (pathname === '/api/connector-signin') return true // back from a service's page, maybe in another browser
  return !pathname.startsWith('/_serverFn/') && !pathname.startsWith('/api/')
}

/** Whether a request a browser sent came from another site (Sec-Fetch-Site, else Origin). */
export function isCrossSite(request: Request) {
  const site = request.headers.get('sec-fetch-site')
  if (site !== null) return site !== 'same-origin' && site !== 'none'
  const origin = request.headers.get('origin')
  if (origin === null) return false
  try {
    return !isAllowedHost(new URL(origin).host)
  } catch {
    return true // "null" (sandboxed frames, some redirects) or junk
  }
}

/**
 * Headers every answer gets (src/start.ts), but /api/file, which has its own stricter ones:
 * - no framing by other sites (a hidden frame could trick taps into deleting or posting, and its
 *   requests would pass the same-origin checks above);
 * - no Referer to other sites (it would name Nocha's tailnet host);
 * - a CSP so a slip in the markdown sanitizer can't run script: none from elsewhere, and an inline
 *   one only with the page's nonce (TanStack puts it on its own: router.tsx). blob: is the recorder's AudioWorklet
 *   (src/lib/recorder.ts). Pictures only from Nocha: one from the web comes through api/img.ts.
 */
export const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "worker-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'self'",
  ].join('; '),
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
}

/** The SECURITY_HEADERS a path gets: none for /api/file, which sets its own (a stricter, sandboxed CSP). */
export function securityHeadersFor(pathname: string, nonce?: string): [string, string][] {
  if (pathname.startsWith('/api/file/')) return []
  const all = Object.entries(SECURITY_HEADERS)
  if (!nonce) return all
  return all.map(([k, v]) => [k, k === 'content-security-policy' ? v.replace("script-src 'self'", `script-src 'self' 'nonce-${nonce}'`) : v])
}

/** A page's script nonce: fresh each time, so a page someone else wrote can't know it. */
export const newNonce = () => crypto.randomUUID().replace(/-/g, '')
