// Settings → Connectors: the MCP servers jobs may use. bin/connector (lib/connectors.py) asks them and keeps what
// they have in connectors.json; the key is kept here, with Nocha's keys (KEYS), and never goes back to the browser. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '#/server/paths.server'
import type { Reach } from '#/lib/reach'
import { runBin } from '#/server/bin.server'
import { checkKey, setEnv } from '#/server/voice-key.server'

export type ConnectorTool = { name: string; description: string; readOnly: boolean; on: boolean }
/** signedIn: on the service's own page; lost: that sign-in is over. */
export type Connector = { id: string; name: string; url: string; hasKey: boolean; signedIn: boolean; lost: boolean; tools: ConnectorTool[] }
type Told = Connector & { keyName: string }

const TIMEOUT = 150_000 // a slow server, asked a few times
const ask = async <T>(args: string[], input?: unknown) => JSON.parse(await runBin('connector', args, TIMEOUT, input === undefined ? undefined : JSON.stringify(input))) as T
const shown = ({ id, name, url, hasKey, signedIn, lost, tools }: Told): Connector => ({ id, name, url, hasKey, signedIn, lost, tools })

export const listConnectors = async () => (await ask<Told[]>(['list'])).map(shown)

/** Kept only if the server answers. With a key. */
export async function addConnector(name: string, url: string, typed: string): Promise<Connector> {
  const key = checkKey(typed.trim())
  const made = await ask<Told>(['add'], { name, url, key })
  try {
    setEnv({ [made.keyName]: key })
  } catch (e) {
    await ask(['remove', made.id])
    throw e
  }
  return { ...shown(made), hasKey: !!key }
}

export const refreshConnector = async (id: string) => shown(await ask<Told>(['refresh', id]))

/** The tools jobs may use, and no others. */
export const chooseTools = async (id: string, tools: string[]) => shown(await ask<Told>(['choose', id], tools))

export async function removeConnector(id: string) {
  const { keyName } = await ask<{ keyName: string }>(['remove', id])
  setEnv({ [keyName]: '' })
}

/** Where a service's page sends back to (routes/api/connector-signin.ts): where I'm looking at Nocha now, `origin`, as long as
 *  this request came there too. */
export function signInReturn(origin: string, host: string | null) {
  const u = URL.canParse(origin) ? new URL(origin) : null
  if (!u || !host || u.host !== host || !/^https?:$/.test(u.protocol)) throw new Error('Open Nocha at its own address, then try again')
  return `${u.origin}/api/connector-signin`
}

/** Without a key: added at once if the server wants none, else the service's page to sign in on. `id`: one that's there, again. */
export async function connectTo(to: { name: string; url: string } | { id: string }, redirect: string): Promise<{ connector: Connector } | { page: string }> {
  const r = await ask<{ connector: Told } | { page: string }>(['connect'], { ...to, redirect })
  if ('connector' in r) return { connector: shown(r.connector) }
  if (!/^https?:\/\//.test(r.page)) throw new Error('That isn’t a page to sign in on')
  return { page: r.page }
}

// How the last one went, for the page it comes back to: not in its address, where a link could make it say anything.
type Said = { ok: boolean; text: string; at: number }
const g = globalThis as { __nochaSignInSaid?: Said }

export async function finishSignIn(back: URLSearchParams) {
  const given = Object.fromEntries(['state', 'code', 'iss', 'error'].map((k) => [k, (back.get(k) ?? '').slice(0, 4000)]))
  try {
    const c = shown(await ask<Told>(['finish'], given))
    g.__nochaSignInSaid = { ok: true, text: `${c.name} is connected`, at: Date.now() }
  } catch (e) {
    g.__nochaSignInSaid = { ok: false, text: e instanceof Error ? e.message : String(e), at: Date.now() }
  }
}

/** Said once, and not long after. */
export function signInSaid(): { ok: boolean; text: string } | null {
  const s = g.__nochaSignInSaid
  delete g.__nochaSignInSaid
  return s && Date.now() - s.at < 5 * 60_000 ? { ok: s.ok, text: s.text } : null
}

/** The connectors' names by id, read from their file: for the pages that only name them. */
function names(): Map<string, string> {
  try {
    const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'connectors.json'), 'utf8')) as { id: string; name: string }[]
    return new Map(all.map((c) => [c.id, c.name]))
  } catch {
    return new Map() // none yet
  }
}

/** Rules, or limits, as what they reach outside this computer. */
export function reachOfRules(all: ({ web: boolean; connectors?: string[] } | null)[]): Reach[] {
  const known = names()
  return all.map((r) => ({ web: !!r?.web, connectors: (r?.connectors ?? []).map((id) => ({ id, name: known.get(id) ?? id, there: known.has(id) })) }))
}
