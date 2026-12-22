// GET /api/img?u=<url>: a picture from the web, as a post shows it (markdown images, link previews'
// thumbnails). Nocha fetches it (server/link-titles.server.ts fetchImage: public addresses only, at
// most MAX_IMAGE_BYTES), so the site never sees the phone or the computer reading the post, and the
// page's CSP can keep pictures to Nocha's own address. Kept a while in memory, and by the browser.
import { createFileRoute } from '@tanstack/react-router'
import { fetchImage } from '#/server/link-titles.server'
import { isCrossSite } from '#/server/request-checks.server'

type Kept = { type: string; bytes: Buffer; at: number } | { failed: true; at: number }
const g = globalThis as unknown as { __nochaImages?: Map<string, Kept>; __nochaImageBytes?: number }
const kept = (g.__nochaImages ??= new Map())
/** What the memory keeps, all pictures together. */
const MAX_KEPT_BYTES = 64 * 1024 * 1024
const FAILED_FOR_MS = 10 * 60_000
const inFlight = new Map<string, Promise<Kept>>()

function keep(url: string, k: Kept) {
  kept.delete(url)
  kept.set(url, k)
  let total = (g.__nochaImageBytes ?? 0) + ('bytes' in k ? k.bytes.length : 0)
  // Oldest first, until it fits.
  for (const [u, v] of kept) {
    if (total <= MAX_KEPT_BYTES) break
    if (u === url) continue
    kept.delete(u)
    if ('bytes' in v) total -= v.bytes.length
  }
  g.__nochaImageBytes = total
}

async function load(url: string): Promise<Kept> {
  const have = kept.get(url)
  if (have && ('bytes' in have || Date.now() - have.at < FAILED_FOR_MS)) return have
  let p = inFlight.get(url)
  if (!p) {
    p = fetchImage(url).then((r) => {
      const k: Kept = r ? { ...r, at: Date.now() } : { failed: true, at: Date.now() }
      if (have && 'bytes' in have) g.__nochaImageBytes = (g.__nochaImageBytes ?? 0) - have.bytes.length
      keep(url, k)
      return k
    })
    inFlight.set(url, p)
    void p.finally(() => inFlight.delete(url))
  }
  return p
}

export const Route = createFileRoute('/api/img')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        // Only for Nocha's own pages: another site can't make Nocha fetch for it.
        if (isCrossSite(request)) return new Response('Forbidden', { status: 403 })
        const url = new URL(request.url).searchParams.get('u') ?? ''
        if (!/^https?:\/\//i.test(url) || url.length > 4000) return new Response('Not a picture address', { status: 400 })
        // Temporary: a picture the phone kept never gets here, so this shows what it asks for again.
        const phone = /iPhone|iPad/.test(request.headers.get('user-agent') ?? '')
        console.log(`img ${new Date().toISOString()} ${phone ? 'phone' : 'other'} ${kept.has(url) ? 'from memory' : 'fetched'} ${url.slice(0, 120)}`)
        const k = await load(url)
        if (!('bytes' in k)) return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } })
        return new Response(new Uint8Array(k.bytes), {
          headers: {
            'content-type': k.type,
            'content-length': String(k.bytes.length),
            'cache-control': 'private, max-age=604800',
            'x-content-type-options': 'nosniff',
            // An SVG opened on its own can't run script on Nocha's address.
            'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
            'cross-origin-resource-policy': 'same-origin',
          },
        })
      },
    },
  },
})
