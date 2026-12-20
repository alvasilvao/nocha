// Voice → text with Meta's Muse Voice Transcribe (docs: dev.meta.ai, "speech to text"). Server only:
// the API key (MODEL_API_KEY, from the data folder's .env via docker/start) never reaches the browser.
// The browser sends a WAV (mono, 16-bit, 24 kHz), we forward it and log how much audio it was.
import { stmt } from '#/server/db.server'
import { HttpError } from '#/server/http.server'
import { ensureDaily, formatDate } from '#/server/periodic.server'
import { Conflict, hashOf, insertUnderHeading, readNoteFile, refresh, resolve, saveNote, appendNote } from '#/server/notes.server'
import { addTodo } from '#/server/todos.server'
import { errorText } from '#/lib/errors'
import { folders, voiceSettings } from '#/server/paths.server'

/** The daily template's folder ('Templates/'): its notes aren't words to listen for. */
const TEMPLATES = folders().dailyTemplate.replace(/[^/]*$/, '') || '\0'

const MUSE_URL = process.env.MUSE_URL || 'https://api.meta.ai/v1/asr/transcribe'
export const MODEL = process.env.MUSE_MODEL || 'muse-voice-transcribe-1.0'
/** Muse's limits: 32 MB a request, 10 minutes of audio. */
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

/** A RIFF/WAVE file, mono 16-bit PCM at 16 or 24 kHz: the only audio Muse takes. */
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

type MuseResponse = {
  transcript?: string
  audioDurationMs?: number
  turns?: { transcript: string }[]
}

export function logUsage(audioMs: number, mode: VoiceMode, error?: string) {
  try {
    stmt('INSERT INTO transcriptions (created_at, audio_ms, mode, ok, error) VALUES (?, ?, ?, ?, ?)').run(
      Date.now(),
      audioMs,
      mode,
      error ? 0 : 1,
      error ?? null,
    )
  } catch {}
}

/** The text of a WAV (the fallback when live streaming fails, and voice captures). */
export async function transcribe(wav: Buffer, mode: VoiceMode): Promise<string> {
  const key = process.env.MODEL_API_KEY
  if (!key) throw new VoiceError('Voice needs MODEL_API_KEY in the data folder’s .env (then restart Nocha)', 503)
  const audioMs = checkWav(wav)
  const request = {
    model: MODEL,
    audioEncoding: 'WAV',
    mode: 'PUSH_TO_TALK',
    languageBias: LANGUAGES,
    keywords: keywords(),
  }
  const form = new FormData()
  form.append('request', new Blob([JSON.stringify(request)], { type: 'application/json' }))
  form.append('audio', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'audio.wav')

  let res: Response
  try {
    res = await fetch(MUSE_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      body: form,
      signal: AbortSignal.timeout(120_000),
    })
  } catch (e) {
    logUsage(audioMs, mode, 'network')
    throw new VoiceError(`Couldn't reach Meta: ${errorText(e)}`, 502)
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    let msg = body.slice(0, 300)
    try {
      const j = JSON.parse(body)
      msg = j.error?.message ?? j.message ?? msg
    } catch {}
    logUsage(audioMs, mode, `${res.status} ${msg}`.slice(0, 300))
    throw new VoiceError(
      res.status === 429 ? 'Meta is rate-limiting voice right now. Try again in a moment.' : `Meta said ${res.status}: ${msg}`,
      res.status === 429 ? 429 : 502,
    )
  }
  const data = (await res.json()) as MuseResponse
  logUsage(data.audioDurationMs ?? audioMs, mode)
  return (data.transcript ?? (data.turns ?? []).map((t) => t.transcript).join(' ')).trim()
}

// ── Into notes ───────────────────────────────────────────────────────────────────────────

/** Adds a captured thought to its day's note as `- HH:MM text`, under `## Log` if it has one. */
export function captureToToday(text: string, d = new Date()) {
  const id = ensureDaily(d)
  const line = `- ${formatDate(d, 'HH:mm')} ${text.replace(/\s*\n\s*/g, ' ').trim()}`
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = readNoteFile(id) ?? ''
    try {
      saveNote(id, insertUnderHeading(current, 'Log', line), hashOf(current))
      return { id, line }
    } catch (e) {
      // Changed between the read and the write (an autosave): read again. Anything else is real.
      if (!(e instanceof Conflict)) throw e
    }
  }
  throw new VoiceError("Couldn't add to today's note", 409)
}

/** A to-do word at the start of a capture ("task", "tasks"…): nocha.toml's [voice] task_words. */
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const taskCuePattern = (words: string[]) =>
  new RegExp(`^\\s*(?:${words.map((w) => escapeRe(w.trim()) + 's?').join('|')})(?![\\p{L}\\p{N}])[\\s,.:;!¡-]*(.*)$`, 'isu')
const TASK_CUE = VOICE.taskWords.length ? taskCuePattern(VOICE.taskWords) : null // [] = no cue

/**
 * A capture that starts with a to-do word ("task" by default; nocha.toml's [voice]) is a to-do: the
 * rest, without the word. Muse may write "Task:", "Task," or "Tasks"; null when there's no cue (or
 * nothing after it).
 */
export function taskCue(text: string, cue: RegExp | null = TASK_CUE) {
  const m = cue?.exec(text)
  if (!m || !m[1].trim()) return null
  const rest = m[1].trim()
  return rest[0].toUpperCase() + rest.slice(1)
}

/** A capture as a to-do (`- [ ] text` at the end of that day's note), the cue word dropped. */
function captureAsTask(text: string, d = new Date()) {
  const { noteId, raw } = addTodo(taskCue(text) ?? text.trim(), d)
  return { id: noteId, line: raw, task: true as const }
}

type CaptureTo = 'today' | 'task'

/** Where a capture goes: `today` turns into a to-do when it starts with the cue word. */
export function saveCaptureText(text: string, to: CaptureTo, d = new Date()) {
  if (to === 'task' || taskCue(text)) return captureAsTask(text, d)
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
  return true
}

/** Dictation that finished after its note was closed: added to the end of that note. */
export function appendDictation(id: string, text: string) {
  if (readNoteFile(id) === null) throw new VoiceError('That note is gone', 404)
  appendNote(id, text)
  return { id }
}

/** Minutes transcribed this month and what they cost (nocha.toml's [voice] price; failed requests aren't billed). */
export function usageThisMonth(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  const r = stmt('SELECT COALESCE(SUM(CASE WHEN ok THEN audio_ms END), 0) AS ms, COUNT(*) AS n, SUM(ok = 0) AS failed FROM transcriptions WHERE created_at >= ?')
    .get(start) as { ms: number; n: number; failed: number | null }
  const minutes = r.ms / 60_000
  return { minutes, requests: r.n, failed: r.failed ?? 0, cost: (minutes / 60) * VOICE.pricePerHour, keySet: !!process.env.MODEL_API_KEY }
}

