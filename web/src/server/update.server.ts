// New versions of Nocha: asks GitHub for the newest release a few times a day (Settings → Updates turns that
// off) and says so when it's newer than the live one. Server only.
//
// It only says so: Nocha's container reaches neither Docker nor the code folder, on purpose, so the update
// itself is `git pull && bin/nocha update` on its computer. GitHub learns this computer's address, as with
// any web page, and nothing about the notes or this Nocha.
import { hm, ymd } from '#/lib/dates'
import { notify } from './bus.server'
import { stmt } from './db.server'
import { postMessage } from './messages.server'
import { liveVersion } from './version.server'

const REPO = 'alvasilvao/nocha'
const EVERY_MS = 6 * 3_600_000
/** Couldn't look (offline, say): again sooner. */
const RETRY_MS = 3_600_000
const TIMEOUT_MS = 10_000
const MAX_NOTES = 3000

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
  /** Nocha's folder on its computer, for the command. */
  code: string | null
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

export function updateState(live: Live = liveVersion()): UpdateState {
  const f = found()
  const release = isNew(f, live)
  const d = f ? new Date(f.at) : null
  return {
    auto: checksItself(),
    checkedAt: d ? `${ymd(d)} ${hm(d)}` : null,
    problem: f?.problem ?? null,
    released: !!f?.release,
    available: release ? { release, url: releasePage(release) } : null,
    code: process.env.NOCHA_CODE_ON_HOST || null,
  }
}
const releasePage = (release: string) => `https://github.com/${REPO}/releases/tag/${release}`

/** The home list's row: there's a new version. */
export const updateRow = (live: Live = liveVersion()) => !!isNew(found(), live)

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
    body: [`# Nocha ${release} is out`, f.notes, `[On GitHub](${releasePage(release)}). [How to update](/settings?section=updates).`].filter(Boolean).join('\n\n'),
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
