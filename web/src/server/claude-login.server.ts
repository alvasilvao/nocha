// Claude's sign-in from the page (Settings → Claude, Welcome), through bin/claude-login: it runs
// `claude auth login` in a pseudo-terminal, gives the link, takes the code. One sign-in at a time,
// in memory (a Nocha restart forgets it: start again). Server only.
import { execFile, spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { CODE } from '#/server/paths.server'

const run = promisify(execFile)
const tool = () => process.env.CLAUDE_LOGIN || path.join(CODE, 'bin', 'claude-login')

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
type Login = { child: ChildProcessWithoutNullStreams; url: Promise<string>; done: Promise<Ended>; next: () => Promise<Ended> }
const g = globalThis as unknown as { __claudeLogin?: Login }

function begin(): Login {
  const child = spawn(tool(), ['start'], { stdio: ['pipe', 'pipe', 'pipe'] })
  const lines = createInterface({ input: child.stdout })
  let gotUrl: (u: string) => void = () => {}
  let gotDone: (d: Ended) => void = () => {}
  let gotRetry: ((d: Ended) => void) | null = null
  const url = new Promise<string>((resolve, reject) => {
    gotUrl = resolve
    setTimeout(() => reject(new Error('Claude didn’t give a sign-in link (try again)')), 30_000).unref()
  })
  const done = new Promise<Ended>((resolve) => (gotDone = resolve))
  // The answer to the code just sent: refused (another try, same sign-in) or the end.
  const next = () => Promise.race([done, new Promise<Ended>((r) => (gotRetry = r))])
  lines.on('line', (l) => {
    try {
      const m = JSON.parse(l) as { url?: string; done?: boolean; ok?: boolean; said?: string; retry?: string }
      if (m.url) gotUrl(m.url)
      if (m.retry !== undefined) gotRetry?.({ ok: false, said: m.retry, retry: true })
      if (m.done) gotDone({ ok: !!m.ok, said: m.said ?? '' })
    } catch {
      // not ours
    }
  })
  child.on('exit', () => {
    gotDone({ ok: false, said: 'The sign-in ended.' })
    if (g.__claudeLogin?.child === child) g.__claudeLogin = undefined
  })
  url.catch(() => child.kill())
  return { child, url, done, next }
}

/** Starts a sign-in (or goes on with the one started): the link to open. */
export async function startClaudeLogin(): Promise<{ url: string }> {
  const cur = g.__claudeLogin
  if (cur && cur.child.exitCode === null) return { url: await cur.url }
  g.__claudeLogin = begin()
  return { url: await g.__claudeLogin.url }
}

/** The code the sign-in page gave: typed into the login; then whether it worked. */
export async function sendClaudeCode(code: string): Promise<ClaudeStatus & { said?: string }> {
  const cur = g.__claudeLogin
  const c = code.trim()
  if (!cur || cur.child.exitCode !== null) throw new Error('No sign-in going: start again')
  if (!/^[\w#.~-]{8,2000}$/.test(c)) throw new Error('That doesn’t look like the code: copy it whole')
  const answer = cur.next()
  cur.child.stdin.write(`${c}\n`)
  const timeout = new Promise<Ended>((r) => setTimeout(() => r({ ok: false, said: 'No answer from Claude yet.' }), 60_000).unref())
  const end = await Promise.race([answer, timeout])
  if (end.retry) return { loggedIn: false, said: end.said }
  cur.child.stdin.end()
  const status = await claudeStatus()
  return { ...status, said: status.loggedIn ? undefined : end.said }
}

/** Stops a sign-in going. */
export function cancelClaudeLogin() {
  g.__claudeLogin?.child.kill()
  g.__claudeLogin = undefined
}
