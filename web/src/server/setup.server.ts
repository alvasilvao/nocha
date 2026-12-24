// What's left to set up, for the home list (components/SetupList.tsx): the notes, your name, Claude, a first
// message to an agent, a first job, the phone, voice. Asked for with every page, so it's cheap: files and settings, and Claude's sign-in
// (a command) checked aside. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { DM_PREFIX } from '#/lib/dm'
import { address } from './access.server'
import { notify } from './bus.server'
import { aiStatus } from './claude-login.server'
import { startQueued } from './first-runs.server'
import { stmt } from './db.server'
import { ROOT, replyCommand } from './paths.server'
import { listCalendars } from '#/server/outside-calendars.server'
import { voiceProvider } from '#/server/voice-providers.server'

export type SetupStep = 'notes' | 'history' | 'profile' | 'claude' | 'dm' | 'job' | 'phone' | 'voice' | 'calendar'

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
 * most every 20 s. Until a look finds it signed in it's still to do: a new install's first page is often
 * drawn before the look is back, and before it hears of changes. */
const look = { at: 0, signedIn: false }
function claudeSignedIn() {
  if (has('setup_claude')) return true
  if (Date.now() - look.at > 20_000) {
    look.at = Date.now()
    void aiStatus().then((s) => {
      look.signedIn = s.loggedIn
      if (s.loggedIn) claudeIsIn()
    })
  }
  return look.signedIn
}
/** Just signed in from the page: no waiting for the next look. What waited for a sign-in starts. */
export const claudeIsIn = () => {
  mark('setup_claude')
  void startQueued()
}

/** I've written to an agent (lib/dm.ts: dm-<agent>). */
export const messagedAgent = () =>
  !!stmt("SELECT 1 FROM messages WHERE author = 'me' AND substr(channel_id, 1, 3) = ? LIMIT 1").get(DM_PREFIX)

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

/** Every step this Nocha has, in order, and whether it's done: ticked in the list until all are. */
export function setupSteps(request: Request): { left: SetupStep[]; done: SetupStep[] } {
  seeDevice(request)
  const left: SetupStep[] = []
  const done: SetupStep[] = []
  const step = (name: SetupStep, isDone: boolean) => void (isDone ? done : left).push(name)
  const history = fs.existsSync(path.join(ROOT, 'state', 'notes-history'))
  // The install asked which folder (bin/nocha setup, mounted by compose.yml): only their history is left to choose.
  step('notes', !!process.env.NOCHA_NOTES_ON_HOST || history)
  step('history', history)
  // A plain inbox (nocha.toml's reply = "") runs no jobs.
  const runs = replyCommand() !== null
  if (runs) {
    step('claude', claudeSignedIn())
    step('job', anyJob())
  }
  step('profile', has('name')) // Settings → Profile saved one
  if (runs) step('dm', messagedAgent())
  step('phone', deviceSeen())
  step('voice', !!voiceProvider() || has('setup_voice'))
  step('calendar', listCalendars().length > 0)
  return { left, done }
}
