// Pages and data sent compressed (server/compress.server.ts, src/start.ts).
import zlib from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { compressed, pickEncoding } from '#/server/compress.server'

const get = (enc: string | null, method = 'GET') =>
  new Request('http://127.0.0.1/x', { method, headers: enc === null ? {} : { 'accept-encoding': enc } })
const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', ...headers } })
const big = '<p>hello nocha</p>'.repeat(500)

describe('pickEncoding', () => {
  it('prefers br, then gzip, and honours q=0', () => {
    expect(pickEncoding('gzip, deflate, br')).toBe('br')
    expect(pickEncoding('gzip')).toBe('gzip')
    expect(pickEncoding('br;q=0, gzip;q=0.8')).toBe('gzip')
    expect(pickEncoding('identity')).toBeNull()
    expect(pickEncoding(null)).toBeNull()
  })
})

describe('compressed', () => {
  it('compresses a page with br and it decodes back', async () => {
    const res = compressed(get('br, gzip'), html(big, { 'x-frame-options': 'DENY' }))
    expect(res.headers.get('content-encoding')).toBe('br')
    expect(res.headers.get('vary')).toContain('Accept-Encoding')
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    const bytes = Buffer.from(await res.arrayBuffer())
    expect(bytes.length).toBeLessThan(big.length / 10)
    expect(zlib.brotliDecompressSync(bytes).toString()).toBe(big)
  })

  it('and JSON with gzip', async () => {
    const body = JSON.stringify({ rows: Array.from({ length: 200 }, (_, i) => ({ i, text: 'row' })) })
    const res = compressed(get('gzip'), new Response(body, { headers: { 'content-type': 'application/json' } }))
    expect(res.headers.get('content-encoding')).toBe('gzip')
    expect(zlib.gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toBe(body)
  })

  it('sends a stream piece by piece, not all at the end', async () => {
    let push!: (s: string) => void
    let end!: () => void
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        push = (s) => c.enqueue(new TextEncoder().encode(s))
        end = () => c.close()
      },
    })
    const res = compressed(get('gzip'), new Response(body, { headers: { 'content-type': 'text/html' } }))
    const reader = res.body!.getReader()
    push('<html><head><title>first part</title></head>')
    const first = await reader.read() // arrives before the stream ends
    expect(first.done).toBe(false)
    push('<body>rest</body></html>')
    end()
    const parts = [Buffer.from(first.value!)]
    for (let r = await reader.read(); !r.done; r = await reader.read()) parts.push(Buffer.from(r.value))
    expect(zlib.gunzipSync(Buffer.concat(parts)).toString()).toBe('<html><head><title>first part</title></head><body>rest</body></html>')
  })

  it('leaves alone what it should', () => {
    const same = (req: Request, res: Response) => expect(compressed(req, res)).toBe(res)
    same(get(null), html(big))
    same(get('br', 'HEAD'), html(big))
    same(get('br'), new Response(big, { headers: { 'content-type': 'text/event-stream' } }))
    same(get('br'), new Response(big, { headers: { 'content-type': 'image/png' } }))
    same(get('br'), html('tiny', { 'content-length': '4' }))
    same(get('br'), html(big, { 'content-encoding': 'br' }))
  })
})
