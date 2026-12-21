// The Tailscale shipped with Nocha (compose.yml's tailscale service). Server only.
//
// Nocha never talks to tailscaled: its socket would be within reach of a run with a shell. They share
// the data folder's state/tailscale/ instead, which runs can neither read nor write (compose.yml says
// what each file is). Here: what it says (status.json, served.json, serve.log) and what Nocha asks of it
// (login, serve).
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './paths.server'

export const TS_DIR = path.join(ROOT, 'state', 'tailscale')

/** How Nocha is served by it: not at all, to the tailnet, or through Funnel to anyone (with a passkey). */
export type Serving = 'off' | 'tailnet' | 'funnel'

export type Bundled = {
  /** off: no Tailscale container (or it stopped: its status is old); needs-login: not signed in; starting:
   * signed in, connecting; running: on the tailnet. */
  state: 'off' | 'needs-login' | 'starting' | 'running'
  /** The sign-in link it's waiting on, if any. */
  authUrl: string | null
  /** Its name on the tailnet (nocha.tail1234.ts.net), once signed in. */
  dnsName: string | null
  /** The Tailscale login it's signed in as: the tailnet's owner, for Nocha. */
  owner: string | null
  /** Whether the tailnet lets it have HTTPS certificates and Funnel. */
  https: boolean
  funnelAllowed: boolean
  /** What it serves now, and what Nocha last asked for. */
  serving: Serving
  wanted: Serving
  /** Waiting for HTTPS or Funnel to be turned on for the tailnet: the link to do that. */
  enableUrl: string | null
  /** The last request failed: what it said. */
  error: string | null
}

/** status.json is written every 2 s: older than this, the container isn't running. */
const STALE_MS = 30_000

type Status = {
  BackendState?: string
  AuthURL?: string
  Self?: { DNSName?: string; UserID?: number; CapMap?: Record<string, unknown> | null; Capabilities?: string[] | null }
  User?: Record<string, { LoginName?: string }> | null
}

function readJson<T>(file: string): { value: T; mtime: number } | null {
  try {
    const p = path.join(TS_DIR, file)
    const mtime = fs.statSync(p).mtimeMs
    return { value: JSON.parse(fs.readFileSync(p, 'utf8')) as T, mtime }
  } catch {
    return null
  }
}

const readText = (file: string) => {
  try {
    return fs.readFileSync(path.join(TS_DIR, file), 'utf8')
  } catch {
    return ''
  }
}

const isServing = (v: string): v is Serving => v === 'off' || v === 'tailnet' || v === 'funnel'
const modeOf = (line: string): Serving => {
  const m = line.trim().split(/\s+/)[0] ?? ''
  return isServing(m) ? m : 'off'
}

const hasCap = (self: Status['Self'], cap: string) =>
  !!self && (Object.prototype.hasOwnProperty.call(self.CapMap ?? {}, cap) || (self.Capabilities ?? []).includes(cap))

/** What it serves, from served.json (tailscale serve status --json) for its own name on 443. */
function servingOf(dnsName: string | null): Serving {
  if (!dnsName) return 'off'
  const sc = readJson<{ Web?: Record<string, unknown>; AllowFunnel?: Record<string, boolean> }>('served.json')?.value
  const key = `${dnsName}:443`
  if (!sc?.Web?.[key]) return 'off'
  return sc.AllowFunnel?.[key] ? 'funnel' : 'tailnet'
}

export function bundled(now = Date.now()): Bundled {
  const read = readJson<Status>('status.json')
  const st = read?.value
  const off: Bundled = {
    state: 'off', authUrl: null, dnsName: null, owner: null, https: false, funnelAllowed: false,
    serving: 'off', wanted: 'off', enableUrl: null, error: null,
  }
  if (!st || !read || now - read.mtime > STALE_MS) return off
  const self = st.Self
  const backend = st.BackendState ?? ''
  const dnsName = backend === 'Running' && self?.DNSName ? self.DNSName.replace(/\.$/, '') : null
  const owner = self?.UserID != null ? (st.User?.[String(self.UserID)]?.LoginName ?? null) : null
  const serving = servingOf(dnsName)
  const wanted = modeOf(readText('serve'))
  const applied = modeOf(readText('applied'))
  const log = readText('serve.log')
  // Asked for, not there yet: either the command is waiting (a link to turn a feature on), or it failed.
  const pending = wanted !== serving
  const enableUrl = pending ? (log.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0] ?? null) : null
  const failed = pending && applied !== wanted && !enableUrl && log.trim() !== ''
  return {
    state: backend === 'Running' ? 'running' : backend === 'NeedsLogin' || backend === 'NeedsMachineAuth' ? 'needs-login' : backend === 'Starting' ? 'starting' : 'needs-login',
    authUrl: backend === 'Running' ? null : st.AuthURL || null,
    dnsName,
    owner: backend === 'Running' && owner && !owner.includes(' ') ? owner : null,
    https: hasCap(self, 'https'),
    funnelAllowed: hasCap(self, 'funnel'),
    serving,
    wanted,
    enableUrl,
    error: failed ? log.trim().split('\n').slice(-3).join('\n') : null,
  }
}

/** Whether the computer's own Tailscale has Funnel on for Nocha, as bin/nocha phone last left it (Nocha
 * can't ask that Tailscale itself). */
export const hostFunnel = () => readText('host').trim() === 'funnel'

function write(file: string, text: string) {
  fs.mkdirSync(TS_DIR, { recursive: true })
  const p = path.join(TS_DIR, file)
  fs.writeFileSync(p + '.new', text, { mode: 0o600 })
  fs.renameSync(p + '.new', p)
}

/** Ask it for a sign-in link (it shows up in bundled().authUrl within a few seconds). */
export function requestLogin() {
  write('login', String(Date.now()))
}

/** Ask it to serve Nocha this way. A new number each time, so a request that failed is tried again. */
export function requestServing(mode: Serving) {
  write('serve', `${mode} ${Date.now()}\n`)
}

/** Its name on the tailnet, for the Host check (request-checks.server.ts): read at most once a few seconds. */
let cached: { at: number; name: string | null } = { at: 0, name: null }
export function bundledName(now = Date.now()): string | null {
  if (now - cached.at > 5_000) cached = { at: now, name: bundled(now).dnsName }
  return cached.name
}

/** The login it's signed in as, cached like bundledName. */
let cachedOwner: { at: number; owner: string | null } = { at: 0, owner: null }
export function bundledOwner(now = Date.now()): string | null {
  if (now - cachedOwner.at > 5_000) cachedOwner = { at: now, owner: bundled(now).owner }
  return cachedOwner.owner
}

/** For tests: forget what was read. */
export function forgetBundled() {
  cached = { at: 0, name: null }
  cachedOwner = { at: 0, owner: null }
}
