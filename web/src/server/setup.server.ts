// What's left to set up, for the home list (components/SetupList.tsx): the notes, your name, Claude, a first
// message to an agent, a first job, the phone, voice. Asked for with every page, so it's cheap: files and settings, and Claude's sign-in
// (a command) checked aside. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { DM_CHANNEL, DM_PREFIX } from '#/lib/dm'
import { address } from './access.server'
import { notify } from './bus.server'
import { claudeStatus } from './claude-login.server'
import { stmt } from './db.server'
import { ROOT, replyCommand } from './paths.server'

export type SetupStep = 'notes' | 'profile' | 'claude' | 'dm' | 'job' | 'phone' | 'voice'

const has = (key: string) => !!stmt('SELECT 1 FROM settings WHERE key = ?').get(key)
/** Remembered; open pages are told, so the list there follows. */
const mark = (key: string) => {
  if (has(key)) return
  stmt("INSERT OR IGNORE INTO settings (key, value) VALUES (?, '1')").run(key)
  notify('setup')
}

const seenKey = (host: string) => `device_seen:${host}`

/** Another device opened Nocha: this request came through Tailscale (start.ts let it in already), to the
 * address Nocha has now. Kept by address: at a new one, passkeys and the home screen app start over. */
function seeDevice(request: Request) {
  if (!request.headers.has('x-forwarded-for')) return
  const host = request.headers.get('host')?.toLowerCase().replace(/:\d+$/, '')
  if (host && host === hostNow()) mark(seenKey(host))
}
const hostNow = () => {
  const at = address()
  return at ? new URL(at).hostname : null
}
export const deviceSeen = () => {
  const host = hostNow()
  return !!host && has(seenKey(host))
}

/** Claude's sign-in, once seen, stays done here (signed out later, #alerts says so). Looked at aside, at
 * most every 20 s; null until the first look is back. */
const look: { at: number; signedIn: boolean | null } = { at: 0, signedIn: null }
function claudeSignedIn() {
  if (has('setup_claude')) return true
  if (Date.now() - look.at > 20_000) {
    look.at = Date.now()
    void claudeStatus().then((s) => {
      const first = look.signedIn === null
      look.signedIn = s.loggedIn
      if (s.loggedIn) mark('setup_claude')
      else if (first) notify('setup')
    })
  }
  return look.signedIn
}
/** Just signed in from the page: no waiting for the next look. */
export const claudeIsIn = () => mark('setup_claude')

/** I've written to an agent (lib/dm.ts: `claude`, or dm-<agent>). */
export const messagedAgent = () =>
  !!stmt("SELECT 1 FROM messages WHERE author = 'me' AND (channel_id = ? OR substr(channel_id, 1, 3) = ?) LIMIT 1").get(DM_CHANNEL, DM_PREFIX)

const anyJob = () => {
  try {
    return fs.readdirSync(path.join(ROOT, 'jobs')).some((n) => fs.existsSync(path.join(ROOT, 'jobs', n, 'job.toml')))
  } catch {
    return false
  }
}

/** The device's own dictation will do: no key asked for any more. */
export const ownDictation = () => mark('setup_voice')
export const usesOwnDictation = () => has('setup_voice')

/** The steps left, in order. */
export function setupLeft(request: Request): SetupStep[] {
  seeDevice(request)
  const left: SetupStep[] = []
  if (!fs.existsSync(path.join(ROOT, 'state', 'notes-history'))) left.push('notes')
  if (!has('name')) left.push('profile') // Settings → Profile saved one
  // A plain inbox (nocha.toml's reply = "") runs no jobs.
  if (replyCommand() !== null) {
    if (claudeSignedIn() === false) left.push('claude')
    if (!messagedAgent()) left.push('dm')
    if (!anyJob()) left.push('job')
  }
  if (!deviceSeen()) left.push('phone')
  if (!process.env.MODEL_API_KEY && !has('setup_voice')) left.push('voice')
  return left
}
