// Live dictation: the browser streams audio to Nocha in small chunks while you speak, Nocha keeps a
// WebSocket to Muse (wss://api.meta.ai/v1/asr/realtime) and passes the partial text back (SSE). When
// you stop, the final text follows within ~0.2 s (measured 2026-12-13), not ~10 s as with a file.
// The browser never sees the key: it goes in Muse's handshake frame, from here.
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { LANGUAGES, MODEL, VoiceError, keywords, logUsage } from '#/server/voice.server'
import type { VoiceMode } from '#/server/voice.server'
import { keyOf, voiceProvider } from '#/server/voice-providers.server'

const WS_URL = process.env.MUSE_WS_URL || 'wss://api.meta.ai/v1/asr/realtime'
const BYTES_PER_SECOND = 48_000 // 24 kHz, 16-bit, mono (PCM_24KHZ)
/** No audio for this long: the page is gone, close the session. */
const IDLE_MS = 20_000
/** Muse's file limit is 10 min; live sessions get the same, plus a margin. */
const MAX_MS = 11 * 60_000
/** After endStream, how long to wait for the final text before using the last partial. */
const FINAL_WAIT_MS = 15_000

export type LiveEvent = { type: 'partial'; text: string } | { type: 'error'; message: string } | { type: 'closed' }

class LiveSession {
  readonly id = randomUUID()
  readonly events = new EventEmitter()
  private ws: WebSocket
  private ready = false
  private queued: Uint8Array<ArrayBuffer>[] = []
  private bytes = 0
  private partial = ''
  private final: string | null = null
  private error: string | null = null
  private closed = false
  private ended = false
  private settle: Array<() => void> = []
  lastSeen = Date.now()
  readonly started = Date.now()

  constructor(
    key: string,
    readonly mode: VoiceMode,
  ) {
    this.events.setMaxListeners(5)
    this.ws = new WebSocket(WS_URL)
    this.ws.binaryType = 'arraybuffer'
    this.ws.onopen = () =>
      this.ws.send(
        JSON.stringify({
          authorization: { accessToken: `Bearer ${key}` },
          audioEncoding: 'PCM_24KHZ',
          model: MODEL,
          mode: 'PUSH_TO_TALK',
          partialMode: 'CUMULATIVE',
          emitAudioProgress: false,
          languageBias: LANGUAGES,
          keywords: keywords(),
        }),
      )
    this.ws.onmessage = (e) => this.onMessage(String(e.data))
    // Node's WebSocket may report a failed connection with an error and no close event: end here.
    this.ws.onerror = () => {
      this.fail('Lost the connection to Meta')
      this.finish()
    }
    this.ws.onclose = (e) => {
      if (e.code !== 1000 && !this.final) this.fail(closeReason(e.code, e.reason))
      this.finish()
    }
  }

  private onMessage(raw: string) {
    let m: { type?: string; sessionId?: string; transcript?: string; final?: boolean; message?: string }
    try {
      m = JSON.parse(raw)
    } catch {
      return
    }
    if (!m.type && m.sessionId) {
      // Handshake accepted: send what was recorded while it was being set up (~1.7 s).
      this.ready = true
      for (const chunk of this.queued) this.ws.send(chunk)
      this.queued = []
      if (this.ended) this.ws.send(JSON.stringify({ type: 'endStream' }))
      return
    }
    if (m.type === 'transcript' && typeof m.transcript === 'string') {
      if (m.final) this.final = m.transcript.trim()
      else {
        this.partial = m.transcript
        this.events.emit('event', { type: 'partial', text: m.transcript } satisfies LiveEvent)
      }
    } else if (m.type === 'error') {
      this.fail(m.message ?? 'Meta reported an error')
      this.cancel()
    }
  }

  audio(chunk: Uint8Array<ArrayBuffer>) {
    // Refusing audio once it's failed lets the page switch to sending the recording at once.
    if (this.closed || this.error) throw new VoiceError(this.error ?? 'This dictation has ended', this.error ? 502 : 410)
    if (this.ended) return
    this.lastSeen = Date.now()
    this.bytes += chunk.length
    if (this.ready) this.ws.send(chunk)
    else this.queued.push(chunk)
  }

  /** Stops the audio and waits for the final text. */
  async end(): Promise<string> {
    if (!this.ended) {
      this.ended = true
      if (this.ready) this.ws.send(JSON.stringify({ type: 'endStream' }))
    }
    if (!this.closed)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.ws.close()
          this.finish()
        }, FINAL_WAIT_MS)
        this.settle.push(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    if (this.final === null && this.error) throw new VoiceError(this.error, 502)
    return (this.final ?? this.partial).trim()
  }

  cancel() {
    this.ended = true
    try {
      this.ws.close()
    } catch {}
    this.finish()
  }

  get isClosed() {
    return this.closed
  }

  private fail(message: string) {
    if (this.error) return
    this.error = message
    this.events.emit('event', { type: 'error', message } satisfies LiveEvent)
  }

  private finish() {
    if (this.closed) return
    this.closed = true
    // Kept a little longer, so a late `end` still gets the text or the real error.
    setTimeout(() => sessions.delete(this.id), 30_000).unref()
    if (this.bytes) logUsage(Math.round((this.bytes / BYTES_PER_SECOND) * 1000), this.mode, this.final === null ? (this.error ?? 'no final text') : undefined)
    this.events.emit('event', { type: 'closed' } satisfies LiveEvent)
    for (const f of this.settle.splice(0)) f()
  }
}

function closeReason(code: number, reason: string) {
  if (code === 1013) return 'Meta is rate-limiting voice right now'
  if (code === 1008) return `Meta refused the stream${reason ? `: ${reason}` : ''}`
  return `Meta closed the stream (${code}${reason ? ` ${reason}` : ''})`
}

const g = globalThis as unknown as { __liveSessions?: Map<string, LiveSession>; __liveSweep?: NodeJS.Timeout }
const sessions = (g.__liveSessions ??= new Map())

// Sessions left behind (page closed, phone asleep) are closed so they don't run up the bill.
g.__liveSweep ??= setInterval(() => {
  const now = Date.now()
  for (const s of sessions.values()) if (!s.isClosed && (now - s.lastSeen > IDLE_MS || now - s.started > MAX_MS)) s.cancel()
}, 5_000).unref()

/** A new session's id; null when the provider chosen writes out recordings only (only Muse streams). */
export function startLive(mode: VoiceMode) {
  const provider = voiceProvider()
  if (!provider) throw new VoiceError('Voice isn’t set up: Settings → Voice', 503)
  if (provider !== 'muse') return null
  const key = keyOf('muse')
  if ([...sessions.values()].filter((s) => !s.isClosed).length >= 4) throw new VoiceError('Too many dictations at once', 429)
  const s = new LiveSession(key, mode)
  sessions.set(s.id, s)
  return s.id
}

/** A session by id. Closed ones are only returned for `end` (which then gives its text or error). */
export function liveSession(id: string, closedOk = false) {
  const s = sessions.get(id)
  if (!s || (s.isClosed && !closedOk)) throw new VoiceError('This dictation has ended', 410)
  return s
}
