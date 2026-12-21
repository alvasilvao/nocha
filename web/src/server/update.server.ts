// New versions of Nocha: what the helper on this computer (bin/nocha-helper) found, and asking it to look
// again or to update. Server only.
//
// Nocha's container can reach neither Docker nor the code folder, on purpose. They share the data folder's
// state/update/ instead, which confined runs can neither read nor write (bin/nocha-helper says what each
// file is). What Nocha writes there is only a time: it can ask for an update, never say to what or how.
import fs from 'node:fs'
import path from 'node:path'
import { hm, ymd } from '#/lib/dates'
import { notify } from './bus.server'
import { stmt } from './db.server'
import { postMessage } from './messages.server'
import { ROOT } from './paths.server'
import { liveCommit } from './version.server'

export const UPDATE_DIR = path.join(ROOT, 'state', 'update')
/** `alive` is written every 30 s or less: older than this, the helper isn't running. */
const STALE_S = 150
/** A request the helper hasn't taken yet counts as going for this long. */
const ASKED_S = 60
/** Until there are releases, everything on the branch is new: #nocha-updates says so at most this often. */
const TELL_EVERY_MS = 24 * 3_600_000

export type UpdateState = {
  /** The helper is running: Nocha can look and update by itself. */
  helper: boolean
  /** When it last looked, YYYY-MM-DD HH:MM; null: not yet. */
  checkedAt: string | null
  /** Why it couldn't look. */
  problem: string | null
  /** Why it can't be updated from here, though there may be something new. */
  blocked: string | null
  /** The new version, if there is one: its name (a release's), and what changed, newest first. */
  available: { target: string; release: string | null; count: number; changes: string[] } | null
  /** Asked to look, not back yet. */
  checking: boolean
  /** The last update asked for from here. */
  run: { state: 'updating' | 'done' | 'failed'; at: string | null; step: string | null; problem: string | null } | null
  /** Nocha's folder on its computer, for the commands. */
  code: string | null
}

const text = (file: string) => {
  try {
    return fs.readFileSync(path.join(UPDATE_DIR, file), 'utf8')
  } catch {
    return ''
  }
}
/** name=value lines; `commit` comes many times. */
function fields(file: string) {
  const one: Record<string, string> = {}
  const commits: string[] = []
  for (const line of text(file).split('\n')) {
    const eq = line.indexOf('=')
    if (eq < 1) continue
    const [k, v] = [line.slice(0, eq), line.slice(eq + 1)]
    if (k === 'commit') commits.push(v)
    else one[k] = v
  }
  return { one, commits }
}
const when = (s: string | undefined) => {
  const d = new Date(Number(s) * 1000)
  return s && Number(s) > 0 && !isNaN(+d) ? `${ymd(d)} ${hm(d)}` : null
}
const within = (s: string, seconds: number, now: number) => Number(s) > 0 && now / 1000 - Number(s) < seconds

/** What bin/nocha update is doing, from the last heading (bold) in what it said. */
export function stepOf(log: string) {
  // eslint-disable-next-line no-control-regex
  const said = [...log.matchAll(/^\x1b\[1m(.*?)\x1b\[0m/gm)].at(-1)?.[1] ?? ''
  if (said.startsWith('Building')) return 'Building the new version (a few minutes)'
  if (said.startsWith('Trying')) return 'Trying it on a copy of your data'
  if (said.startsWith('A run is going')) return 'Waiting for a run to end'
  if (/^(Switching|Moving|Replacing|Live)/.test(said)) return 'Switching: Nocha is away for a moment'
  return 'Getting the new version'
}

export function updateState(now = Date.now(), live = liveCommit()): UpdateState {
  const helper = within(text('alive'), STALE_S, now)
  const { one: s, commits } = fields('status')
  const { one: r } = fields('run')
  const asked = helper && within(text('update'), ASKED_S, now)
  const count = Number(s.count) || 0
  // Put in by hand since the helper looked: nothing new.
  const isNew = count > 0 && !!s.target && s.target !== live
  let run: UpdateState['run'] = null
  if (asked) run = { state: 'updating', at: null, step: 'Starting', problem: null }
  else if (r.state === 'updating')
    run = helper
      ? { state: 'updating', at: when(r.started), step: stepOf(text('update.log')), problem: null }
      : { state: 'failed', at: when(r.started), step: null, problem: 'The helper stopped during the update' }
  else if (r.state === 'done' || r.state === 'failed') run = { state: r.state, at: when(r.ended), step: null, problem: r.problem || null }
  return {
    helper,
    checkedAt: when(s.checked),
    problem: s.problem || null,
    blocked: s.blocked || null,
    available: isNew
      ? {
          target: s.target,
          release: s.release || null,
          count: Math.max(commits.length, commits.length < 50 ? 0 : count) || count,
          changes: commits.map((c) => c.slice(c.indexOf(' ') + 1)),
        }
      : null,
    checking: helper && within(text('check'), ASKED_S, now),
    run,
    code: process.env.NOCHA_CODE_ON_HOST || null,
  }
}

/** The home list's row: something to put in, one going in, or one that didn't. */
export function updateRow(s = updateState()): 'available' | 'updating' | 'failed' | null {
  if (!s.helper) return null
  if (s.run?.state === 'updating') return 'updating'
  if (!s.available) return null
  if (s.run?.state === 'failed') return 'failed'
  return s.blocked ? null : 'available'
}

function ask(file: 'check' | 'update') {
  const p = path.join(UPDATE_DIR, file)
  fs.writeFileSync(p + '.new', String(Math.floor(Date.now() / 1000)), { mode: 0o600 })
  fs.renameSync(p + '.new', p)
  notify('update')
}
const needHelper = (s: UpdateState) => {
  if (!s.helper) throw new Error('Nocha’s helper isn’t running on its computer: bin/nocha helper on')
}

/** Look for a new version now. */
export function requestCheck() {
  needHelper(updateState())
  ask('check')
}

/** Update to the newest version. */
export function requestUpdate() {
  const s = updateState()
  needHelper(s)
  if (s.run?.state === 'updating') return
  if (s.blocked) throw new Error(s.blocked)
  if (!s.available) throw new Error('There’s nothing new to update to')
  ask('update')
}

const plain = (s: string) => s.replace(/[\\`*_[\]<>#|~]/g, '\\$&').slice(0, 200)

let seen: string | null = null
/**
 * Tells open pages when what the helper says changed, and posts a new version to #nocha-updates (one post,
 * replaced by the next), once each. Without releases, at most once a day. Never throws.
 */
export function watchUpdates(now = Date.now(), live = liveCommit()) {
  try {
    const s = updateState(now, live)
    const print = JSON.stringify([updateRow(s), s.available?.target, s.helper])
    if (seen !== null && seen !== print) notify('update')
    seen = print
    const a = s.available
    if (!a || updateRow(s) !== 'available') return
    const told = String(stmt("SELECT value FROM settings WHERE key = 'update_told'", true).get() ?? '')
    const [target, at] = told.split(' ')
    if (target === a.target || (!a.release && now - Number(at || 0) < TELL_EVERY_MS)) return
    const more = a.count - Math.min(a.changes.length, 10)
    postMessage({
      channel: 'nocha-updates',
      channelInfo: { name: 'nocha-updates', icon: '⬆️', label: 'Nocha updates' },
      source: 'nocha-update',
      version: a.target,
      body: [
        `# ${a.release ? `Nocha ${a.release} is out` : 'There’s a new version of Nocha'}`,
        a.changes.slice(0, 10).map((c) => `- ${plain(c)}`).join('\n') + (more > 0 ? `\n- and ${more} more` : ''),
        'Update in Settings → Updates.',
      ].join('\n\n'),
    })
    stmt("INSERT INTO settings (key, value) VALUES ('update_told', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").run(`${a.target} ${now}`)
  } catch (e) {
    console.error('updates:', e)
  }
}
