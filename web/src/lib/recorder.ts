// Records the microphone as a WAV that Muse takes as is: mono, 16-bit PCM, 24 kHz (its native rate).
// MediaRecorder only makes webm/opus, so this taps the raw samples with an AudioWorklet instead.
// Browser only. Needs a secure page (https or localhost), which Nocha is.

import { spaceFetch } from '#/lib/space'
import { measureMic } from '#/lib/perf'

const RATE = 24_000
/** Muse takes at most 10 minutes; stop a little before. */
export const MAX_MS = 590_000

// The audio comes 128 samples at a time, 190 times a second: passed on by four, so the page has fewer messages to
// take while the sheet opens. (What's not passed on yet when it stops is lost: 20 ms at most.)
const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buf = new Float32Array(512)
    this.n = 0
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (!ch) return true
    if (this.n + ch.length > this.buf.length) this.send()
    if (ch.length > this.buf.length) this.port.postMessage(ch.slice(0))
    else {
      this.buf.set(ch, this.n)
      this.n += ch.length
      if (this.n === this.buf.length) this.send()
    }
    return true
  }
  send() {
    if (this.n) this.port.postMessage(this.buf.slice(0, this.n))
    this.n = 0
  }
}
registerProcessor('nocha-tap', Tap)
`

export type Recording = {
  /** Stops and returns the WAV. */
  stop: () => Blob
  /** Stops and throws the audio away. */
  cancel: () => void
  /** Loudness of the last bit of audio, 0–1, for a level meter. */
  level: () => number
  startedAt: number
}

export class MicError extends Error {}

/**
 * The audio context, made and resumed at once, while the tap that started recording still counts:
 * made after the mic opens (an await later), iOS may leave it suspended and the start hangs.
 */
function newContext(rate?: number) {
  const ctx = rate ? new AudioContext({ sampleRate: rate }) : new AudioContext()
  ctx.resume().catch(() => {})
  return ctx
}

async function source(ctx: AudioContext, stream: MediaStream) {
  // Asking for 24 kHz lets the browser resample. Firefox can't connect a mic to a context at a rate
  // other than the device's, so there we record at the native rate and resample on stop.
  try {
    return { ctx, src: ctx.createMediaStreamSource(stream) }
  } catch {
    ctx.close().catch(() => {})
    const native = newContext()
    return { ctx: native, src: native.createMediaStreamSource(stream) }
  }
}

/** `onPcm`: each bit of audio as it comes (24 kHz, 16-bit), for live streaming. The WAV is kept either way. */
export async function startRecording({ onPcm }: { onPcm?: (pcm: Int16Array) => void } = {}): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined')
    throw new MicError('This browser can’t record here (it needs https or localhost).')
  // Before any await: see newContext.
  let t = performance.now()
  const step = (what: string) => {
    measureMic(what, t)
    t = performance.now()
  }
  let early: AudioContext
  try {
    early = newContext(RATE)
  } catch {
    early = newContext()
  }
  step('audio on (now)')
  let stream: MediaStream
  try {
    const asked = navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    step('microphone asked for (now)')
    stream = await asked
    step('microphone opens (wait)')
  } catch (e) {
    early.close().catch(() => {})
    const name = (e as DOMException)?.name
    throw new MicError(
      name === 'NotAllowedError' ? 'Microphone blocked. Allow it for this page in the browser.' : name === 'NotFoundError' ? 'No microphone found.' : `Couldn’t open the microphone (${name ?? e}).`,
    )
  }
  try {
    return await record(early, stream, step, onPcm)
  } catch (e) {
    // Not left on, with nothing to turn it off.
    stream.getTracks().forEach((track) => track.stop())
    early.close().catch(() => {})
    throw e
  }
}

async function record(early: AudioContext, stream: MediaStream, step: (what: string) => void, onPcm?: (pcm: Int16Array) => void): Promise<Recording> {
  const { ctx, src } = await source(early, stream)
  step('microphone connected (now)')
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
  try {
    await ctx.audioWorklet.addModule(url)
  } finally {
    URL.revokeObjectURL(url)
  }
  step('recorder loaded (wait)')
  const tap = new AudioWorkletNode(ctx, 'nocha-tap')
  // Silent output: a node only runs while something pulls from it.
  const mute = ctx.createGain()
  mute.gain.value = 0
  src.connect(tap).connect(mute).connect(ctx.destination)
  if (ctx.state === 'suspended') await ctx.resume()
  step('recording (wait)')

  const chunks: Float32Array[] = []
  let level = 0
  tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
    chunks.push(e.data)
    if (onPcm) onPcm(toInt16(resample(e.data, ctx.sampleRate, RATE)))
    let sum = 0
    for (const v of e.data) sum += v * v
    // Speech sits around 0.02–0.2 RMS; spread that over the meter.
    level = Math.min(1, Math.sqrt(sum / e.data.length) * 6)
  }

  const end = () => {
    tap.port.onmessage = null
    src.disconnect()
    tap.disconnect()
    stream.getTracks().forEach((t) => t.stop())
    ctx.close().catch(() => {})
  }

  return {
    startedAt: Date.now(),
    level: () => level,
    cancel: () => {
      end()
      chunks.length = 0
    },
    stop: () => {
      end()
      const rate = ctx.sampleRate
      return toWav(resample(join(chunks), rate, RATE), RATE)
    },
  }
}

function join(chunks: Float32Array[]) {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0))
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** Linear resampling: plenty for speech going to a recogniser. */
function resample(x: Float32Array, from: number, to: number) {
  if (from === to) return x
  const n = Math.floor((x.length * to) / from)
  const out = new Float32Array(n)
  const step = from / to
  for (let i = 0; i < n; i++) {
    const p = i * step
    const j = Math.floor(p)
    const f = p - j
    out[i] = (x[j] ?? 0) * (1 - f) + (x[j + 1] ?? x[j] ?? 0) * f
  }
  return out
}

function toInt16(x: Float32Array) {
  const out = new Int16Array(x.length)
  for (let i = 0; i < x.length; i++) {
    const s = Math.max(-1, Math.min(1, x[i]))
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return out
}

function toWav(x: Float32Array, rate: number) {
  const buf = new ArrayBuffer(44 + x.length * 2)
  const v = new DataView(buf)
  const str = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + x.length * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true) // fmt chunk size
  v.setUint16(20, 1, true) // PCM
  v.setUint16(22, 1, true) // mono
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true) // bytes per second
  v.setUint16(32, 2, true) // bytes per frame
  v.setUint16(34, 16, true) // bits
  str(36, 'data')
  v.setUint32(40, x.length * 2, true)
  for (let i = 0; i < x.length; i++) {
    const s = Math.max(-1, Math.min(1, x[i]))
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Blob([buf], { type: 'audio/wav' })
}

/** Sends a WAV to a /api/voice route. Throws an Error with Nocha's message, and `status` (0 = offline). */
export async function postWav(url: string, wav: Blob) {
  let res: Response
  try {
    res = await spaceFetch(url, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav })
  } catch (e) {
    // As it came: isUnavailable (lib/errors.ts) knows it, so it reads as offline and not as a failure.
    throw Object.assign(e instanceof Error ? e : new Error(String(e)), { status: 0 })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error ?? `Error ${res.status}`), { status: res.status })
  return data
}
