// Sending to Nocha from an iPhone Shortcut (routes/api/capture.ts), which can't use a passkey: it has a
// capture key instead. The key only adds (Read later, today's note, a to-do): it reads nothing and
// starts no job. One key at a time, kept hashed. Server only.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { cleanSettings } from '#/lib/settings'
import { readShared } from '#/lib/share'
import { stmt } from './db.server'
import { HttpError } from './http.server'
import { saveLink } from './later.server'
import { saveCaptureText } from './voice.server'

const SETTING = 'captureKey'
const sha = (s: string) => createHash('sha256').update(s).digest()

const stored = () => {
  const v = stmt('SELECT value FROM settings WHERE key = ?', true).get(SETTING) as string | undefined
  return v ? (JSON.parse(v) as { hash: string; at: number }) : null
}

/** When the key was made, or null without one. */
export const captureKeyMade = () => stored()?.at ?? null

/** A new key, in place of any before. Shown this once: only its hash is kept. */
export function makeCaptureKey() {
  const key = randomBytes(24).toString('base64url')
  stmt('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    SETTING,
    JSON.stringify({ hash: sha(key).toString('hex'), at: Date.now() }),
  )
  return key
}

export const removeCaptureKey = () => void stmt('DELETE FROM settings WHERE key = ?').run(SETTING)

export function checkCaptureKey(authorization: string | null) {
  const key = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? '')?.[1]
  const kept = stored()
  if (!key || !kept || !timingSafeEqual(sha(key), Buffer.from(kept.hash, 'hex'))) throw new HttpError('Wrong or missing capture key', 401)
}

/** Saves what was sent where Settings says for its kind, or to `to`. Returns what to tell the phone. */
export function capture(body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>
  const field = (name: string) => (typeof b[name] === 'string' ? (b[name] as string).slice(0, 100_000) : '')
  const shared = readShared({ title: field('title'), text: field('text'), url: field('url') })
  if (!shared.text) throw new HttpError('Nothing to save', 400)
  const rows = stmt('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const settings = cleanSettings(Object.fromEntries(rows.map((r) => [r.key, r.value])))
  const asked = field('to')
  const to = asked || (shared.link ? settings.shareLink : settings.shareText)
  if (to === 'later') {
    if (!shared.link) throw new HttpError('Read later takes a link', 400)
    saveLink(shared.link.url, shared.link.title)
    return 'Saved to Read later'
  }
  if (to !== 'today' && to !== 'task') throw new HttpError('to is later, today or task', 400)
  return 'task' in saveCaptureText(shared.text, to) ? 'Added to To-do' : 'Added to today'
}
