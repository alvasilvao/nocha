// New versions of Nocha: asks GitHub for the newest release a few times a day (Settings → Updates turns that
// off) and says so when it's newer than the live one. Server only.
//
// Nocha's container reaches neither Docker nor its folder on the computer, on purpose, so it can't update itself. The
// updater can, a container next to it (bin/nocha-updater says how they talk): Nocha asks, with a file that holds
// only the time, never what to install. Without one, it's a
// command on its computer: `bin/nocha update`, after `git pull` in a clone someone works in. GitHub learns this computer's address, as with
// any web page, and nothing about the notes or this Nocha.
import fs from 'node:fs'
import path from 'node:path'
import { hm, ymd } from '#/lib/dates'
import { notify } from './bus.server'
import { stmt } from './db.server'
import { postMessage } from './messages.server'
import { ROOT } from './paths.server'
import { liveVersion } from './version.server'

const REPO = 'alvasilvao/nocha'
const EVERY_MS = 6 * 3_600_000
/** Couldn't look (offline, say): again sooner. */
const RETRY_MS = 3_600_000
const TIMEOUT_MS = 10_000
const MAX_NOTES = 3000
/** The page looks again when it's opened and the last look is older than this. */
const FRESH_MS = 5 * 60_000

export const UPDATE_DIR = path.join(ROOT, 'state', 'update')
/** `alive` is written every 20 s: older than this, the updater isn't there. */
const STALE_S = 90
/** A request the updater hasn't taken yet counts as going for this long. */
const ASKED_S = 60

export type UpdateState = {
  /** Looks by itself. */
  auto: boolean
  /** When it last looked, YYYY-MM-DD HH:MM; null: not yet. */
  checkedAt: string | null
  /** Why it couldn't look. */
  problem: string | null
  /** There's a release to compare with (none yet: nothing can be new). */
  released: boolean
  /** The newer release, if there is one, and its page on GitHub. */
  available: { release: string; url: string } | null
  /** The last look was just now; if not, opening the page looks again. */
  fresh: boolean
  /** The updater is there: Update is a button. */
  updater: boolean
  /** The last update asked for from here. */
  run: { state: 'updating' | 'done' | 'failed'; at: string | null; step: string | null; problem: string | null } | null
  /** Nocha's folder on its computer, for the command. */
  code: string | null
  /** Installed, not run from a clone of the code: the command differs. */
  installed: boolean
}

/** What the last look found. */
type Found = { at: number; problem: string | null; release: string | null; commit: string | null; notes: string }
export type Live = { release: string | null; commit: string | null }
type Get = (url: string, init: RequestInit) => Promise<Response>

const read = (key: string) => stmt('SELECT value FROM settings WHERE key = ?', true).get(key) as string | undefined
const write = (key: string, value: string) =>
  stmt('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value)

function found(): Found | null {
  try {
    return JSON.parse(read('update_found') ?? 'null') as Found | null
  } catch {
    return null
  }
}

const parts = (v: string | null) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(v ?? '')?.slice(1).map(Number) ?? null
/** v0.10.0 is newer than v0.9.1, and any release than none; v1.0.0-rc1 isn't a release. */
export function newer(a: string | null, b: string | null) {
  const [x, y] = [parts(a), parts(b)]
  if (!x || !y) return !!x
  const i = x.findIndex((n, j) => n !== y[j])
  return i >= 0 && x[i] > y[i]
}
/** The release found, when it's newer than the live version. Its commit counts too: one tagged after it went live. */
const isNew = (f: Found | null, live: Live) => (f?.release && newer(f.release, live.release) && f.commit !== live.commit ? f.release : null)

export const checksItself = () => read('update_check') !== 'off'
export function setChecksItself(on: boolean) {
  write('update_check', on ? 'on' : 'off')
  notify('update')
}

const text = (file: string) => {
  try {
    return fs.readFileSync(path.join(UPDATE_DIR, file), 'utf8')
  } catch {
    return ''
  }
}
const within = (s: string, seconds: number, now: number) => Number(s) > 0 && now / 1000 - Number(s) < seconds
const at = (s: string | undefined) => {
  const d = new Date(Number(s) * 1000)
  return Number(s) > 0 && !isNaN(+d) ? `${ymd(d)} ${hm(d)}` : null
}

/** What bin/nocha update is doing, from what it said last. */
export function stepOf(log: string) {
  // eslint-disable-next-line no-control-regex
  const said = log.replace(/\x1b\[[0-9;]*m/g, '').split('\n')
  const last = said.filter((l) => /^(Trying|A run is going|Still going|Switching|Moving|Replacing|Live)|(Downloading|Adding|Building) /.test(l)).at(-1) ?? ''
  if (last.startsWith('Trying')) return 'Trying it on a copy of your data'
  if (last.startsWith('A run is going')) return 'Waiting for a job to finish'
  if (/^(Still going|Switching|Moving|Replacing|Live)/.test(last)) return 'Switching: Nocha is away for a moment'
  if (last.includes('Building')) return 'Building the new version (a few minutes)'
  return 'Downloading the new version'
}

const fields = (file: string) =>
  Object.fromEntries(text(file).split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) as Record<string, string | undefined>
/** Asks the updater for something: a file that says only when. */
function askUpdater(file: string, now: number) {
  const p = path.join(UPDATE_DIR, file)
  fs.writeFileSync(p + '.new', String(Math.floor(now / 1000)), { mode: 0o600 })
  fs.renameSync(p + '.new', p)
}

/** Longest a start of Tailscale counts as going (its image downloads), and how long Nocha takes to hear from one that did. */
const STARTING_S = 600
const HEARD_S = 20

export type TailscaleStart = {
  /** The updater is there: starting it is a button. */
  button: boolean
  state: 'starting' | 'failed' | null
  problem: string | null
}
export function tailscaleStart(now = Date.now()): TailscaleStart {
  const button = within(text('alive'), STALE_S, now)
  const r = fields('tailscale.run')
  const going =
    within(text('tailscale'), ASKED_S, now) ||
    (r.state === 'starting' && within(r.at ?? '', STARTING_S, now)) ||
    (r.state === 'done' && within(r.at ?? '', HEARD_S, now))
  if (button && going) return { button, state: 'starting', problem: null }
  return { button, state: r.state === 'failed' ? 'failed' : null, problem: r.state === 'failed' ? r.problem || null : null }
}
export function requestTailscale(now = Date.now()) {
  const s = tailscaleStart(now)
  if (!s.button) throw new Error('Nocha’s updater isn’t running: start Tailscale with the command')
  if (s.state !== 'starting') askUpdater('tailscale', now)
}

function lastRun(updater: boolean, now: number): UpdateState['run'] {
  if (updater && within(text('update'), ASKED_S, now)) return { state: 'updating', at: null, step: 'Starting', problem: null }
  const r = fields('run')
  if (r.state === 'updating') return { state: 'updating', at: at(r.started), step: stepOf(text('update.log')), problem: null }
  if (r.state === 'done' || r.state === 'failed') return { state: r.state, at: at(r.ended), step: null, problem: r.problem || null }
  return null
}

/** Asks the updater for the newest release. */
export function requestUpdate(live: Live = liveVersion(), now = Date.now()) {
  const s = updateState(live, now)
  if (!s.updater) throw new Error('Nocha’s updater isn’t running: update with the command')
  if (s.run?.state === 'updating') return
  if (!s.available) throw new Error('There’s nothing new to update to')
  askUpdater('update', now)
}

export function updateState(live: Live = liveVersion(), now = Date.now()): UpdateState {
  // A clone's updater is for the folder picker and Tailscale: it never updates the clone.
  const updater = within(text('alive'), STALE_S, now) && !!process.env.NOCHA_INSTALLED
  const f = found()
  const release = isNew(f, live)
  const d = f ? new Date(f.at) : null
  return {
    auto: checksItself(),
    checkedAt: d ? `${ymd(d)} ${hm(d)}` : null,
    problem: f?.problem ?? null,
    released: !!f?.release,
    fresh: !!f && now - f.at < FRESH_MS,
    updater,
    run: lastRun(updater, now),
    available: release ? { release, url: releasePage(release) } : null,
    code: process.env.NOCHA_CODE_ON_HOST || null,
    installed: !!process.env.NOCHA_INSTALLED,
  }
}
const releasePage = (release: string) => `https://github.com/${REPO}/releases/tag/${release}`

/** The home list's row: there's a new version, or it's going in. */
export function updateRow(live: Live = liveVersion(), now = Date.now()): 'available' | 'updating' | null {
  if (lastRun(within(text('alive'), STALE_S, now), now)?.state === 'updating') return 'updating'
  return isNew(found(), live) ? 'available' : null
}

async function ask(get: Get, path: string, accept: string) {
  const res = await get(`https://api.github.com/repos/${REPO}/${path}`, {
    headers: { accept, 'user-agent': 'Nocha' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  // Nothing there: no release yet (or the repo isn't public).
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
  return res.text()
}

async function look(live: Live, get: Get, now: number) {
  const was = found()
  const f: Found = { at: now, problem: null, release: null, commit: null, notes: '' }
  try {
    const latest = await ask(get, 'releases/latest', 'application/vnd.github+json')
    if (latest) {
      const r = JSON.parse(latest) as { tag_name?: unknown; body?: unknown }
      if (typeof r.tag_name === 'string' && parts(r.tag_name)) f.release = r.tag_name
      if (typeof r.body === 'string') f.notes = r.body.trim().slice(0, MAX_NOTES)
      if (f.release && newer(f.release, live.release))
        f.commit = (await ask(get, `commits/${f.release}`, 'application/vnd.github.sha'))?.trim() || null
    }
  } catch (e) {
    // What was found before still stands.
    const why = e instanceof Error && e.name === 'TimeoutError' ? 'GitHub took too long to answer' : e instanceof TypeError ? 'GitHub can’t be reached' : e instanceof SyntaxError ? 'GitHub’s answer made no sense' : String(e instanceof Error ? e.message : e)
    Object.assign(f, was, { at: now, problem: why })
  }
  write('update_found', JSON.stringify(f))
  tell(f, live)
  notify('update')
}

/** Posts a new release to #nocha-updates (one post, replaced by the next), once each. */
function tell(f: Found, live: Live) {
  const release = isNew(f, live)
  if (!release || read('update_told') === release) return
  postMessage({
    channel: 'nocha-updates',
    channelInfo: { name: 'nocha-updates', icon: '⬆️', label: 'Nocha updates' },
    source: 'nocha-update',
    version: release,
    body: [`# Nocha ${release} is out`, f.notes, `[On GitHub](${releasePage(release)}). [Update](/settings?section=updates).`].filter(Boolean).join('\n\n'),
  })
  write('update_told', release)
}

let going: Promise<void> | null = null
/** Look for a new version now. One look at a time. */
export function checkNow(live: Live = liveVersion(), get: Get = fetch, now = Date.now()) {
  going ??= look(live, get, now).finally(() => (going = null))
  return going
}

/**
 * Looks when it's time to (the background timer calls it often). Not when it's turned off, in dev, or in
 * the trial of a new version on a copy of the data (bin/nocha update). Never throws.
 */
export async function watchUpdates(live: Live & { deployed?: boolean } = liveVersion(), get: Get = fetch, now = Date.now()) {
  try {
    if (!live.deployed || process.env.NOCHA_SCHEDULER === 'off' || !checksItself()) return
    const f = found()
    if (f && now - f.at < (f.problem ? RETRY_MS : EVERY_MS)) return
    await checkNow(live, get, now)
  } catch (e) {
    console.error('updates:', e)
  }
}
