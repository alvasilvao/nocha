// Signing in from the page (Settings → AI): Claude through bin/claude-login (`claude auth login` in a
// pseudo-terminal), pi through bin/pi-login. Both give a link and take what comes back. One sign-in at a
// time, in memory (a Nocha restart forgets it: start again). Server only.
import { execFile, spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { localServer } from '#/server/local-model.server'
import type { LocalServer } from '#/server/local-model.server'
import { CODE } from '#/server/paths.server'

const run = promisify(execFile)
const tool = () => process.env.CLAUDE_LOGIN || path.join(CODE, 'bin', 'claude-login')
const piTool = () => process.env.PI_LOGIN || path.join(CODE, 'bin', 'pi-login')
const aiConfig = () => path.join(CODE, 'bin', 'ai-config')

export type Engine = { engine: 'claude' | 'pi'; model: string }
export type PiStatus = {
  loggedIn: string[]
  models: Record<string, string[]>
  /** Dollars per million tokens, [in, out], by provider and model. */
  prices?: Record<string, Record<string, [number, number]>>
  /** Each model's name (GPT-6.2 Sol), by provider and model. */
  names?: Record<string, Record<string, string>>
}
/** `code`: the page gives something to paste back; `enter`: a code to type there. */
export type Link = { url: string; say?: string; code?: boolean; enter?: string }

/** Which AI runs what doesn't say otherwise (nocha.toml); `chosen`: false while that's only the default. */
export async function engineChoice(): Promise<Engine & { chosen: boolean }> {
  try {
    return JSON.parse((await run(aiConfig(), [], { timeout: 30_000 })).stdout) as Engine & { chosen: boolean }
  } catch {
    return { engine: 'claude', model: '', chosen: false }
  }
}

export type Ai = {
  /** The AI in use: chosen in Settings → AI, or Claude signed in with nothing chosen (from before there was a
   *  choice, or in a terminal). null on a new install: nobody has picked one. */
  choice: Engine | null
  /** Claude Code is signed in. */
  claude: boolean
  pi: PiStatus
  /** A server of your own; its models are also in pi's, as `local`. */
  local: LocalServer
  /** There's a key for web search (EXA_API_KEY). */
  searchKey: boolean
}

export async function aiState(): Promise<Ai> {
  const [{ chosen, ...c }, claude, signedIn, local] = await Promise.all([engineChoice(), claudeStatus(), piStatus(), localServer()])
  const pi: PiStatus = local.url ? { ...signedIn, loggedIn: [...signedIn.loggedIn, 'local'], models: { ...signedIn.models, local: local.models } } : signedIn
  return { choice: chosen || claude.loggedIn ? c : null, claude: claude.loggedIn, pi, local, searchKey: !!process.env.EXA_API_KEY }
}

export async function chooseEngine(c: Engine) {
  await run(aiConfig(), ['set', c.engine, ...(c.model ? [c.model] : [])], { timeout: 30_000 })
  return engineChoice()
}

export async function piStatus(): Promise<PiStatus> {
  try {
    const s = JSON.parse((await run(piTool(), ['status'], { timeout: 30_000, maxBuffer: 5_000_000 })).stdout) as Partial<PiStatus>
    // Where pi can't load, pi-login says why instead: nobody signed in, no models.
    return { loggedIn: s.loggedIn ?? [], models: s.models ?? {}, prices: s.prices ?? {}, names: s.names ?? {} }
  } catch {
    return { loggedIn: [], models: {} }
  }
}

/** Whether the chosen AI is signed in. */
export async function aiStatus(): Promise<ClaudeStatus> {
  const c = await engineChoice()
  if (c.engine !== 'pi') return claudeStatus()
  const provider = c.model.split('/')[0]!
  if (provider === 'local') return { loggedIn: !!process.env.LOCAL_MODEL_URL, authMethod: provider }
  return { loggedIn: (await piStatus()).loggedIn.includes(provider), authMethod: provider }
}

export type ClaudeStatus = { loggedIn: boolean; authMethod?: string; email?: string; subscription?: string; error?: string }

/** Whether Claude Code is signed in here, and how. */
export async function claudeStatus(): Promise<ClaudeStatus> {
  try {
    const s = JSON.parse((await run(tool(), ['status'], { timeout: 30_000 })).stdout) as Record<string, unknown>
    const str = (k: string) => (typeof s[k] === 'string' ? (s[k] as string) : undefined)
    return {
      loggedIn: s.loggedIn === true,
      authMethod: str('authMethod'),
      email: str('email') ?? str('emailAddress'),
      subscription: str('subscriptionType') ?? str('subscription'),
      error: str('error'),
    }
  } catch (e) {
    return { loggedIn: false, error: e instanceof Error ? e.message : String(e) }
  }
}

type Ended = { ok: boolean; said: string; retry?: boolean }
type Login = { who: string; child: ChildProcessWithoutNullStreams; url: Promise<Link>; done: Promise<Ended>; next: () => Promise<Ended> }
/** `__loginEnded`: how the last one ended, for a page that comes back to ask (a phone that was away signing in). */
const g = globalThis as unknown as { __claudeLogin?: Login; __loginEnded?: Ended & { who: string } }

function begin(provider: string | null): Login {
  const child = spawn(provider ? piTool() : tool(), provider ? ['start', provider] : ['start'], { stdio: ['pipe', 'pipe', 'pipe'] })
  const lines = createInterface({ input: child.stdout })
  let gotUrl: (u: Link) => void = () => {}
  let gotDone: (d: Ended) => void = () => {}
  let gotRetry: ((d: Ended) => void) | null = null
  const url = new Promise<Link>((resolve, reject) => {
    gotUrl = resolve
    setTimeout(() => reject(new Error('No sign-in link came (try again)')), 30_000).unref()
  })
  const done = new Promise<Ended>((resolve) => (gotDone = resolve))
  void done.then((d) => {
    if (g.__claudeLogin?.child === child) g.__loginEnded = { ...d, who: provider ?? 'claude' }
  })
  // The answer to the code just sent: refused (another try, same sign-in) or the end.
  const next = () => Promise.race([done, new Promise<Ended>((r) => (gotRetry = r))])
  lines.on('line', (l) => {
    try {
      const m = JSON.parse(l) as { url?: string; say?: string; code?: boolean; enter?: string; done?: boolean; ok?: boolean; said?: string; retry?: string }
      if (m.url) gotUrl({ url: m.url, say: m.say, code: m.code, enter: m.enter })
      if (m.retry !== undefined) gotRetry?.({ ok: false, said: m.retry, retry: true })
      if (m.done) gotDone({ ok: !!m.ok, said: m.said ?? '' })
    } catch {
      // not ours
    }
  })
  child.on('exit', () => {
    gotDone({ ok: false, said: 'The sign-in ended.' })
    // After `done` has been told.
    void done.then(() => {
      if (g.__claudeLogin?.child === child) g.__claudeLogin = undefined
    })
  })
  url.catch(() => child.kill())
  return { who: provider ?? 'claude', child, url, done, next }
}

/** Starts a sign-in (or goes on with the one started): Claude's, or with a provider pi's. */
export async function startClaudeLogin(provider: string | null = null): Promise<Link> {
  const cur = g.__claudeLogin
  if (cur && cur.child.exitCode === null && cur.who === (provider ?? 'claude')) return cur.url
  cur?.child.kill()
  g.__loginEnded = undefined
  g.__claudeLogin = begin(provider)
  return g.__claudeLogin.url
}

/** What the sign-in page gave, typed into the login ('' when there's nothing to paste: wait for it);
 * then whether it worked. */
export async function sendClaudeCode(code: string): Promise<ClaudeStatus & { said?: string }> {
  const cur = g.__claudeLogin
  const c = code.trim()
  if (!cur) throw new Error('No sign-in going: start again')
  if (c && !/^[\w#.~:/?&=%+-]{8,4000}$/.test(c)) throw new Error('That doesn’t look right: copy it whole')
  const answer = cur.next()
  if (c && cur.child.exitCode === null) cur.child.stdin.write(`${c}\n`)
  const timeout = new Promise<Ended>((r) => setTimeout(() => r({ ok: false, said: 'No answer yet.', retry: true }), 60_000).unref())
  const end = await Promise.race([answer, timeout])
  if (end.retry) return { loggedIn: false, said: end.said }
  cur.child.stdin.end()
  if (cur.who === 'claude') {
    const status = await claudeStatus()
    return { ...status, said: status.loggedIn ? undefined : end.said }
  }
  g.__claudeLogin = undefined
  return { loggedIn: end.ok, authMethod: cur.who, said: end.ok ? undefined : end.said }
}

/** How the sign-in to a provider goes, for one with nothing to paste back: the page asks until it's over. */
export function loginProgress(provider: string): { going: boolean; ok?: boolean; said?: string } {
  const ended = g.__loginEnded
  if (ended?.who === provider) return { going: false, ok: ended.ok, said: ended.said }
  if (g.__claudeLogin?.who === provider) return { going: true }
  return { going: false, ok: false, said: 'The sign-in was interrupted: start again.' }
}

/** Signs out of Claude, or of one of pi's providers (its key, for those with one). */
export async function signOut(provider: string | null) {
  cancelClaudeLogin()
  const { stdout } = await run(provider ? piTool() : tool(), provider ? ['logout', provider] : ['logout'], { timeout: 40_000 })
  const end = JSON.parse(stdout.trim().split('\n').pop() || '{}') as Partial<Ended>
  if (!end.ok) throw new Error(end.said || 'Couldn’t sign out')
  const still = provider ? (await piStatus()).loggedIn.includes(provider) : (await claudeStatus()).loggedIn
  if (still) throw new Error('It’s still signed in: a key or token set on the computer Nocha runs on may do it.')
}

/** Stops a sign-in going. */
export function cancelClaudeLogin() {
  g.__claudeLogin?.child.kill()
  g.__claudeLogin = undefined
  g.__loginEnded = undefined
}
