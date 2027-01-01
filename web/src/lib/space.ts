// Fixed for this page's entire lifetime. A tab still editing the old space must
// never adopt another tab's destination or replay its outbox there.
const meta = (name: string) => (typeof document !== 'undefined' && document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content) || ''

export const SPACE = import.meta.env.SSR ? process.env.NOCHA_SPACE_ID || '' : meta('nocha-space')
// The original installation retains its unprefixed drafts and offline queues.
export const LEGACY_SPACE = import.meta.env.SSR ? process.env.NOCHA_LEGACY_SPACE === SPACE : meta('nocha-legacy') === '1'
export const spaceKey = (key: string) => (SPACE && !LEGACY_SPACE ? `${SPACE}:${key}` : key)

/** Reject an old tab even if its item ID also exists in the new space.
 * Local CLI and API clients still use the existing authentication checks. */
export function wrongSpace(request: Request, active: string) {
  const from = request.headers.get('x-nocha-space')
  if (from !== null) return from !== active
  if (!active || ['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return false
  const path = new URL(request.url).pathname
  return path.startsWith('/_serverFn/') || path === '/api/upload' || path.startsWith('/api/voice/')
}

export function spaceFetch(input: RequestInfo | URL, init?: RequestInit) {
  if (!SPACE) return fetch(input, init)
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  headers.set('x-nocha-space', SPACE)
  return fetch(input, { ...init, headers }).then((response) => {
    if (response.status === 409 && response.headers.get('x-nocha-space') !== SPACE && response.headers.has('x-nocha-space')) {
      location.replace('/')
      throw new Error('NOCHA_UNAVAILABLE: Space changed. Your draft stays in the previous space.')
    }
    return response
  })
}
