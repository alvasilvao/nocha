// Live dictation from the browser: audio goes to Nocha in small requests while you speak (one at a
// time, in order: what builds up meanwhile goes in the next one), partial text comes back over SSE,
// and end() returns the final text. If anything fails, `failed` says why and the caller falls back to
// sending the whole recording as a file. See routes/api/voice/live.ts.
import { spaceFetch } from '#/lib/space'
import { errorText } from '#/lib/errors'

const HEADERS = { 'X-Nocha-Voice': '1' }
const MAX_SAMPLES = 4 * 24_000 // per request; the route takes up to 5 s

async function post(url: string, init: RequestInit = {}) {
  let res: Response
  try {
    res = await spaceFetch(url, { method: 'POST', ...init, headers: { ...HEADERS, ...init.headers } })
  } catch {
    throw new Error('Nocha can’t be reached')
  }
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Error ${res.status}`)
  return res
}

/** `failed` when the provider has no live text: not a failure, the recording is written out at the end. */
export const NO_LIVE = 'no live text'

export class LiveStream {
  failed: string | null = null
  private id: Promise<string>
  private buf: Int16Array[] = []
  private len = 0
  private pumping: Promise<void> | null = null
  private events: EventSource | null = null
  private done = false

  constructor(mode: 'note' | 'capture', onPartial: (text: string) => void) {
    this.id = post(`/api/voice/live?op=start&mode=${mode}`)
      .then((r) => r.json())
      .then(({ id }: { id: string | null }) => {
        if (!id) throw new Error(NO_LIVE)
        return id
      })
    this.id.then(
      (id) => {
        if (this.done) return
        this.events = new EventSource(`/api/voice/live?id=${encodeURIComponent(id)}`)
        this.events.onmessage = (e) => {
          const m = JSON.parse(e.data) as { type: string; text?: string; message?: string }
          if (m.type === 'partial' && !this.failed) onPartial(m.text ?? '')
          else if (m.type === 'error') this.failed = m.message ?? 'Live dictation failed'
          else if (m.type === 'closed') this.events?.close()
        }
        this.pump()
      },
      (e: Error) => (this.failed = e.message),
    )
    this.id.catch(() => {})
  }

  /** A bit of audio (24 kHz, 16-bit mono). */
  push(pcm: Int16Array) {
    if (this.failed || this.done) return
    this.buf.push(pcm)
    this.len += pcm.length
    this.pump()
  }

  private pump() {
    if (this.pumping) return this.pumping
    this.pumping = (async () => {
      try {
        const id = await this.id
        while (this.len && !this.failed) {
          const chunk = this.take()
          await post(`/api/voice/live?op=audio&id=${encodeURIComponent(id)}`, {
            headers: { 'Content-Type': 'application/octet-stream' },
            body: chunk.buffer as ArrayBuffer,
          })
        }
      } catch (e) {
        this.failed ??= errorText(e)
      } finally {
        this.pumping = null
      }
    })()
    return this.pumping
  }

  /** Up to MAX_SAMPLES of what's waiting, as one array. */
  private take() {
    const n = Math.min(this.len, MAX_SAMPLES)
    const out = new Int16Array(n)
    let at = 0
    while (at < n) {
      const head = this.buf[0]
      const k = Math.min(head.length, n - at)
      out.set(head.subarray(0, k), at)
      at += k
      if (k === head.length) this.buf.shift()
      else this.buf[0] = head.subarray(k)
    }
    this.len -= n
    return out
  }

  /** Sends what's left and returns the final text. Throws if the stream failed (use the recording then). */
  async end(): Promise<string> {
    this.done = true
    try {
      while (this.pumping || (this.len && !this.failed)) await this.pump()
      if (this.failed) throw new Error(this.failed)
      const id = await this.id
      const r = await post(`/api/voice/live?op=end&id=${encodeURIComponent(id)}`)
      return ((await r.json()) as { text: string }).text
    } finally {
      this.events?.close()
    }
  }

  cancel() {
    this.done = true
    this.events?.close()
    this.id.then((id) => post(`/api/voice/live?op=cancel&id=${encodeURIComponent(id)}`)).catch(() => {})
  }
}
