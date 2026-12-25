// Pages (HTML) and server-function data (JSON) sent compressed: 180–270 KB of HTML and 15–70 KB of
// data a call went out as they were (static files are compressed at build time: vite.config.ts).
// Used by src/start.ts on every answer. Server only.
import { Readable } from 'node:stream'
import zlib from 'node:zlib'

const TYPES = /^(text\/html|application\/json)\b/i
/** Below this a body isn't worth it (and a small one may be all there is of a stream so far). */
const MIN_BYTES = 1024

/**
 * `response` saying how long Nocha took to start answering (Server-Timing), for the page's own timings
 * (lib/data-timing.ts) to tell the server's share of a wait from the network's. Pages and data only.
 */
export function timed(response: Response, ms: number): Response {
  if (!TYPES.test(response.headers.get('content-type') ?? '')) return response
  const headers = new Headers(response.headers)
  headers.set('server-timing', `nocha;dur=${Math.max(0, ms).toFixed(1)}`)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/** br, else gzip, if the caller takes it (q=0 means no). */
export function pickEncoding(accept: string | null): 'br' | 'gzip' | null {
  const ok = new Set<string>()
  for (const part of (accept ?? '').toLowerCase().split(',')) {
    const [name, ...params] = part.trim().split(';')
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='))
    if (q && Number(q.slice(2)) === 0) continue
    ok.add(name.trim())
  }
  return ok.has('br') ? 'br' : ok.has('gzip') ? 'gzip' : null
}

/**
 * `response`, compressed for `request` when it's HTML or JSON and the caller takes br or gzip. Each
 * chunk is flushed as it comes, so a streamed page (TanStack's SSR) still arrives piece by piece.
 */
export function compressed(request: Request, response: Response): Response {
  if (request.method === 'HEAD' || !response.body || response.headers.has('content-encoding')) return response
  if (response.status < 200 || response.status === 204 || response.status === 304) return response
  if (!TYPES.test(response.headers.get('content-type') ?? '')) return response
  const length = Number(response.headers.get('content-length') ?? NaN)
  if (length < MIN_BYTES) return response
  const enc = pickEncoding(request.headers.get('accept-encoding'))
  if (!enc) return response

  const z =
    enc === 'br'
      ? zlib.createBrotliCompress({ params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
      : zlib.createGzip({ level: 6 })
  const flush = () => (enc === 'br' ? z.flush(zlib.constants.BROTLI_OPERATION_FLUSH) : z.flush(zlib.constants.Z_SYNC_FLUSH))
  const reader = response.body.getReader()
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!z.write(value)) await new Promise((r) => z.once('drain', r))
        flush()
      }
      z.end()
    } catch (e) {
      z.destroy(e as Error)
    }
  })()
  // The caller went away: stop reading the page.
  z.on('close', () => void reader.cancel().catch(() => {}))

  const headers = new Headers(response.headers)
  headers.set('content-encoding', enc)
  headers.delete('content-length')
  headers.append('vary', 'Accept-Encoding')
  return new Response(Readable.toWeb(z) as ReadableStream, { status: response.status, statusText: response.statusText, headers })
}
