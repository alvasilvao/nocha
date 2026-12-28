// Voice → text with the provider chosen in Settings → Voice (server/voice-providers.server.ts). Server only:
// its API key (from the data folder's .env via docker/start) never reaches the browser.
// The browser sends a WAV (mono, 16-bit, 24 kHz), we forward it and log how much audio it was.
import { didLook } from './look-around.server'
import { stmt } from '#/server/db.server'
import { HttpError } from '#/server/http.server'
import { dailyId, ensureDaily } from '#/server/periodic.server'
import { Conflict, hashOf, insertUnderHeading, readNoteFile, refresh, resolve, saveNote, appendNote } from '#/server/notes.server'
import { addMyTodo } from '#/server/todos.server'
import { wroteIn } from '#/server/written.server'
import { logLine } from '#/lib/dates'
import { errorText } from '#/lib/errors'
import { afterTaskCue, taskCuePattern } from '#/lib/task-cue'
import { textEnd } from '#/lib/tidy-todos'
import { folders, voiceSettings } from '#/server/paths.server'
import { PROVIDERS, chosen, customServer, isProvider, isSetUp, keyOf, voiceProvider } from '#/server/voice-providers.server'
import type { ProviderId } from '#/server/voice-providers.server'

/** The daily template's folder ('Templates/'): its notes aren't words to listen for. */
const TEMPLATES = folders().dailyTemplate.replace(/[^/]*$/, '') || '\0'

const MUSE_URL = process.env.MUSE_URL || 'https://api.meta.ai/v1/asr/transcribe'
export const MODEL = process.env.MUSE_MODEL || 'muse-voice-transcribe-1.0'
/** The most any provider takes (Muse: 32 MB, 10 minutes); each has its own in PROVIDERS. */
export const MAX_BYTES = 32 * 1024 * 1024
/** nocha.toml's [voice]: the to-do words, the price and the keywords note. */
const VOICE = voiceSettings()
/** The languages people speak in (nocha.toml's [voice] languages). */
export const LANGUAGES = VOICE.languages
const MAX_KEYWORDS = 100
/** Muse rejects the whole request if any keyword is longer (checked 2026-12-13; 500 keywords were fine). */
const MAX_KEYWORD_LENGTH = 30

/**
 * What a recording is for (kept in the usage log): `note` is dictation into a note, `capture` a quick
 * thought for today's note. Both use PUSH_TO_TALK (one block of text): ENDPOINTING split sentences at
 * odd places in tests ("the new notes.⏎Feature.").
 */
export type VoiceMode = 'note' | 'capture'

export class VoiceError extends HttpError {
  constructor(message: string, status = 500) {
    super(message, status)
  }
}

/** A RIFF/WAVE file, mono 16-bit PCM at 16 or 24 kHz: what the app records, and the only audio Muse takes. */
function checkWav(wav: Buffer) {
  if (wav.length > MAX_BYTES) throw new VoiceError('Recording too long (max 10 minutes)', 413)
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE')
    throw new VoiceError('Not a WAV file', 400)
  const channels = wav.readUInt16LE(22)
  const rate = wav.readUInt32LE(24)
  const bits = wav.readUInt16LE(34)
  if (channels !== 1 || bits !== 16 || (rate !== 16000 && rate !== 24000))
    throw new VoiceError(`Unsupported WAV (${channels} ch, ${bits} bit, ${rate} Hz)`, 400)
  return Math.round(((wav.length - 44) / (rate * 2)) * 1000)
}

/**
 * Words Muse should spell like the vault does: the titles of the most recently edited notes (not
 * date-named ones, which say nothing) and the lines of the keywords note (nocha.toml's [voice], Voice/Keywords).
 */
export function keywords() {
  const out = new Set<string>()
  const own = VOICE.keywords ? resolve(VOICE.keywords, refresh()) : null
  if (own) {
    for (const line of (readNoteFile(own.id) ?? '').split('\n')) {
      const w = line.replace(/^\s*(?:[-*]\s+|#+\s*)/, '').trim()
      if (w && w.length <= MAX_KEYWORD_LENGTH) out.add(w)
    }
  }
  const titles = [...refresh().values()]
    .filter((e) => !/^\d{4}-/.test(e.title) && !/^Untitled( \d+)?$/.test(e.title) && !e.id.startsWith(TEMPLATES))
    .sort((a, b) => b.mtime - a.mtime)
  for (const e of titles) if (e.title.length <= MAX_KEYWORD_LENGTH) out.add(e.title)
  return [...out].slice(0, MAX_KEYWORDS)
}

/** USD an hour of audio: muse's is nocha.toml's [voice] price. */
const priceOf = (id: ProviderId) => PROVIDERS[id].price ?? VOICE.pricePerHour

export function logUsage(audioMs: number, mode: VoiceMode, error?: string, provider: ProviderId = 'muse') {
  try {
    stmt('INSERT INTO transcriptions (created_at, audio_ms, mode, ok, error, price) VALUES (?, ?, ?, ?, ?, ?)').run(
      Date.now(),
      audioMs,
      mode,
      error ? 0 : 1,
      error ?? null,
      priceOf(provider),
    )
  } catch {}
}

/** nocha.toml's language names as the codes the OpenAI-like APIs take; [] if one isn't known (they then guess). */
export function languageCodes(names: string[] = LANGUAGES) {
  const display = new Intl.DisplayNames(['en'], { type: 'language' })
  const codes = 'ar bg bn ca cs da de el en es et fa fi fr he hi hr hu id it ja ko lt lv ms nl no pl pt ro ru sk sl sr sv sw ta th tl tr uk ur vi zh'.split(' ')
  const out = names.map((n) => codes.find((c) => display.of(c)?.toLowerCase() === n.trim().toLowerCase()))
  return out.every(Boolean) ? (out as string[]) : []
}

type Request_ = { url: string; headers: Record<string, string>; body: FormData | Blob }

/**
 * The request for a provider, each in its own shape. The vault's words go along where they cost nothing
 * extra: ElevenLabs and Deepgram charge for them, so those two get none.
 */
function request(id: ProviderId, wav: Buffer): Request_ {
  const audio = new Blob([new Uint8Array(wav)], { type: 'audio/wav' })
  const form = new FormData()
  const key = keyOf(id)
  const bearer: Record<string, string> = key ? { Authorization: `Bearer ${key}` } : {}
  if (id === 'muse') {
    const spec = { model: MODEL, audioEncoding: 'WAV', mode: 'PUSH_TO_TALK', languageBias: LANGUAGES, keywords: keywords() }
    form.append('request', new Blob([JSON.stringify(spec)], { type: 'application/json' }))
    form.append('audio', audio, 'audio.wav')
    return { url: MUSE_URL, headers: bearer, body: form }
  }
  const own = customServer()
  const url = id === 'custom' ? `${own.url}/audio/transcriptions` : PROVIDERS[id].url!
  const model = id === 'custom' ? own.model : PROVIDERS[id].model!
  const languages = languageCodes()
  const only = languages.length === 1 ? languages[0] : null

  // Deepgram takes the file itself, and its settings in the address.
  if (id === 'deepgram') {
    const q = new URLSearchParams({ model, smart_format: 'true', language: only ?? 'multi' })
    return { url: `${url}?${q}`, headers: { Authorization: `Token ${key}`, 'Content-Type': 'audio/wav' }, body: audio }
  }
  form.append('file', audio, 'audio.wav')
  if (id === 'elevenlabs') {
    form.append('model_id', model)
    if (only) form.append('language_code', only)
    return { url, headers: { 'xi-api-key': key }, body: form }
  }
  form.append('model', model)
  if (id === 'openai') {
    for (const l of languages) form.append('languages[]', l)
    // One < or > in a keyword and the whole request is refused.
    for (const k of keywords()) if (!/[<>\r\n]/.test(k)) form.append('keywords[]', k)
  } else {
    if (only) form.append('language', only)
    // Whisper takes the words as a prompt, of at most 224 tokens.
    const words = keywords().join(', ').slice(0, 600)
    if (id === 'groq' && words) form.append('prompt', words)
    // Mistral takes single words only.
    if (id === 'mistral') for (const k of keywords()) if (!/[\s,]/.test(k)) form.append('context_bias', k)
  }
  return { url, headers: bearer, body: form }
}

type Heard = {
  text?: string
  transcript?: string
  audioDurationMs?: number
  turns?: { transcript: string }[]
  results?: { channels?: { alternatives?: { transcript?: string }[] }[] }
}

/** The text of a WAV (the fallback when live streaming fails, voice captures, and providers with no live text). */
export async function transcribe(wav: Buffer, mode: VoiceMode): Promise<string> {
  const id = voiceProvider()
  if (!id) throw new VoiceError('Voice isn’t set up: Settings → Voice', 503)
  const { name, maxBytes } = PROVIDERS[id]
  const audioMs = checkWav(wav)
  if (wav.length > maxBytes) throw new VoiceError(`Recording too long for ${name}`, 413)
  const { url, headers, body } = request(id, wav)

  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { ...headers, Accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(120_000),
    })
  } catch (e) {
    logUsage(audioMs, mode, 'network', id)
    throw new VoiceError(`Couldn't reach ${name}: ${errorText(e)}`, 502)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    let msg = body.slice(0, 300)
    try {
      const j = JSON.parse(body)
      // ElevenLabs says it in detail.message, Deepgram in err_msg.
      msg = j.error?.message ?? j.detail?.message ?? j.err_msg ?? j.message ?? msg
    } catch {}
    logUsage(audioMs, mode, `${res.status} ${msg}`.slice(0, 300), id)
    throw new VoiceError(
      res.status === 429 ? `Voice is rate-limited by ${name} right now. Try again in a moment.` : `${name} said ${res.status}: ${msg}`,
      res.status === 429 ? 429 : 502,
    )
  }
  const data = (await res.json()) as Heard
  logUsage(data.audioDurationMs ?? audioMs, mode, undefined, id)
  const said = data.text ?? data.transcript ?? data.results?.channels?.[0]?.alternatives?.[0]?.transcript
  return (said ?? (data.turns ?? []).map((t) => t.transcript).join(' ')).trim()
}

// ── Into notes ───────────────────────────────────────────────────────────────────────────

/** A line where a day's writing goes on: under its `## Log` if it has one, else above the to-dos at its bottom. */
export function addToDay(body: string, line: string) {
  if (/^##\s+log\s*$/im.test(body)) return insertUnderHeading(body, 'Log', line)
  const end = textEnd(body)
  const [text, todos] = [body.slice(0, end), body.slice(end)]
  const gap = !todos ? '\n' : todos.startsWith('\n\n') ? '' : todos.startsWith('\n') ? '\n' : '\n\n'
  return text + (text && !text.endsWith('\n') ? '\n' : '') + line + gap + todos
}

/** Adds a captured thought to its day's note as `- HH:MM text` (addToDay). */
export function captureToToday(text: string, d = new Date()) {
  const id = ensureDaily(d)
  const line = logLine(text, d)
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = readNoteFile(id) ?? ''
    try {
      saveNote(id, addToDay(current, line), hashOf(current))
      wroteIn(id, '', line, 0, d.getTime())
      return { id, line }
    } catch (e) {
      // Changed between the read and the write (an autosave): read again. Anything else is real.
      if (!(e instanceof Conflict)) throw e
    }
  }
  throw new VoiceError("Couldn't add to today's note", 409)
}

const TASK_CUE = taskCuePattern(VOICE.taskWords)
export const taskCue = (text: string, cue = TASK_CUE) => afterTaskCue(text, cue)

/** A capture as a to-do (`- [ ] text` at the end of that day's note), the cue word dropped. */
function captureAsTask(text: string, d = new Date()) {
  const { noteId, raw } = addMyTodo(taskCue(text) ?? text.trim(), d)
  return { id: noteId, line: raw, task: true as const }
}

type CaptureTo = 'today' | 'task'

/** Where a capture goes: `today` turns into a to-do when it starts with the cue word. */
export function saveCaptureText(text: string, to: CaptureTo, d = new Date()) {
  if (to === 'task' || taskCue(text)) return captureAsTask(text, d)
  didLook('write')
  return captureToToday(text, d)
}

/** Takes a captured line back out, if it's still there as it was written. */
export function undoCapture(id: string, line: string) {
  const current = readNoteFile(id)
  if (current === null) return false
  const lines = current.split('\n')
  const i = lines.lastIndexOf(line)
  if (i < 0) return false
  lines.splice(i, 1)
  saveNote(id, lines.join('\n'), hashOf(current))
  wroteIn(id, line, '')
  return true
}

/** Dictation that finished after its note was closed: added to the end of that note. In the note of the day it
 * was said it's saved as Today does (`line`: what was written). */
export function appendDictation(id: string, text: string, d = new Date()): { id: string; line?: string; task?: boolean } {
  if (readNoteFile(id) === null) throw new VoiceError('That note is gone', 404)
  if (id === dailyId(d)) return saveCaptureText(text, 'today', d)
  appendNote(id, text)
  wroteIn(id, '', text, 0, d.getTime())
  return { id }
}

/** Minutes transcribed this month and what they cost (each at its provider's price; failed requests aren't billed). */
export function usageThisMonth(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const r = stmt(
    'SELECT COALESCE(SUM(CASE WHEN ok THEN audio_ms END), 0) AS ms, COALESCE(SUM(CASE WHEN ok THEN audio_ms * COALESCE(price, ?) END), 0) AS cost, COUNT(*) AS n, SUM(ok = 0) AS failed FROM transcriptions WHERE created_at >= ?',
  ).get(VOICE.pricePerHour, start) as { ms: number; cost: number; n: number; failed: number | null }
  return { minutes: r.ms / 60_000, requests: r.n, failed: r.failed ?? 0, cost: r.cost / 3_600_000 }
}

/** What Settings → Voice shows: what's chosen and which are set up. No keys. */
export function voiceSetup() {
  const setUp = Object.keys(PROVIDERS).filter((id) => isProvider(id) && isSetUp(id)) as ProviderId[]
  return { chosen: chosen(), setUp, custom: customServer(), musePrice: VOICE.pricePerHour }
}
