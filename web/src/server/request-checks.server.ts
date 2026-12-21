// Which hosts and callers Nocha accepts (used by src/start.ts on every request). Server only.
import { stmt } from './db.server'
import { bundledName, bundledOwner } from './tailscale.server'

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

/** Tailscale logins allowed in from the tailnet: NOCHA_TAILSCALE_USERS, comma-separated (nocha.toml
 * `tailscale_users`: docker/start passes them), and the login the shipped Tailscale was first signed
 * in as (pinOwner). None: anyone on the tailnet, as before. */
const TAILSCALE_USERS = (process.env.NOCHA_TAILSCALE_USERS ?? '')
  .split(',')
  .map((u) => u.trim().toLowerCase())
  .filter(Boolean)

/** The tailnet owner Nocha trusts from the shipped Tailscale: whoever it was first signed in as. Signed
 * in as someone else later (another tailnet), that login isn't let in by it: only with a passkey. */
export const pinnedOwner = () => (stmt("SELECT value FROM settings WHERE key = 'tailnet_owner'", true).get() as string | undefined) ?? null

/** Pins the shipped Tailscale's login as the owner, the first time it's seen signed in. */
export function pinOwner() {
  const owner = bundledOwner()
  if (owner && !pinnedOwner()) stmt("INSERT OR IGNORE INTO settings (key, value) VALUES ('tailnet_owner', ?)").run(owner.toLowerCase())
}

export function trustedLogins() {
  const owner = pinnedOwner()
  return new Set([...TAILSCALE_USERS, ...(owner ? [owner] : [])])
}

/** Headers `tailscale serve` adds to every request it forwards (X-Forwarded-For always; the login ones
 * for a device signed in as a person; Tailscale-Funnel-Request for one from the internet). A program on
 * this machine calling 127.0.0.1 sends none. */
const FORWARDED = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'tailscale-user-login', 'tailscale-headers-info', 'tailscale-funnel-request']

/**
 * Whether the request is from someone let in without signing in (src/start.ts, after the Host check;
 * anyone else needs a passkey: auth.server.ts). One from this machine (a browser here, bin/post: no
 * forwarding headers) always is. One through Funnel never is (serve marks it Tailscale-Funnel-Request,
 * removing any the sender put there). One from the tailnet must carry a trusted Tailscale-User-Login
 * (serve sets it to the sending device's login, replacing any the device sent; none for tagged devices),
 * or anyone on the tailnet when none is trusted. Never by the Host header: serve passes on the one the
 * device sent, so a device on the tailnet could say `Host: localhost`.
 * Trusted only because what reaches Nocha is this machine (127.0.0.1) and serve: the host's, or the
 * shipped Tailscale's over its own compose network.
 */
export function isAllowedCaller(request: Request, users: Set<string> = trustedLogins()) {
  if (request.headers.has('tailscale-funnel-request')) return false
  if (!FORWARDED.some((h) => request.headers.has(h))) return true
  if (users.size === 0) return true
  const login = request.headers.get('tailscale-user-login')?.trim().toLowerCase()
  return !!login && users.has(login)
}

/** What someone not signed in may load (src/start.ts): the sign-in pages, their script, and the app's
 * static files (the code, icons: nothing of yours). */
const OPEN = new Set(['/login', '/pair', '/manifest.webmanifest', '/sw.js', '/offline-assets.json', '/favicon.ico'])
const OPEN_UNDER = ['/api/auth/', '/assets/', '/icons/', '/brand/']
export const isOpen = (pathname: string) => OPEN.has(pathname) || OPEN_UNDER.some((p) => pathname.startsWith(p))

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
