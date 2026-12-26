// A model on a server of your own (Settings → AI): where it is, in the data folder's .env, which
// lib/local_model.py reads at each run; and which models it has. The key never goes back to the browser. Server only.
import fs from 'node:fs'
import { checkKey, setEnv } from '#/server/voice-key.server'

/** Tokens the server gives a conversation, when nobody says (lib/local_model.py's CONTEXT). */
const CONTEXT = 32768

/** Not set up: url ''. error: why its models can't be listed now. */
export type LocalServer = { url: string; context: number; models: string[]; error?: string }

const inDocker = () => fs.existsSync('/.dockerenv')

/** The address as it's used: with /v1, and in Docker "localhost" as the name this computer has from inside. */
export function serverAddress(typed: string, docker = inDocker()) {
  const t = typed.trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '')
  if (!/^https?:\/\/\S+$/.test(t) || !URL.canParse(t)) throw new Error('The address starts with http:// or https://')
  const u = new URL(t)
  if (u.username || u.password || u.search || u.hash) throw new Error('Only the address: a key goes in its own box')
  if (docker && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) u.hostname = 'host.docker.internal'
  if (u.pathname === '/') u.pathname = '/v1'
  return u.href.replace(/\/+$/, '')
}

async function modelsAt(url: string, key: string) {
  let r: Response
  try {
    r = await fetch(`${url}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {}, redirect: 'error', signal: AbortSignal.timeout(5000) })
  } catch {
    throw new Error(`Nothing answers at ${url}. Is the server on, does it accept connections from other than localhost, and does a firewall block it?`)
  }
  if (r.status === 401 || r.status === 403) throw new Error('The server wants a key, or another one')
  const body = (await r.json().catch(() => null)) as { data?: unknown } | null
  if (!r.ok || !Array.isArray(body?.data)) throw new Error(`That address doesn’t list models the way OpenAI’s API does (${r.status})`)
  return (body.data as { id?: unknown }[]).map((m) => m.id).filter((id): id is string => typeof id === 'string' && !!id && !/\s/.test(id))
}

export async function localServer(): Promise<LocalServer> {
  const url = process.env.LOCAL_MODEL_URL || ''
  const context = Number(process.env.LOCAL_MODEL_CONTEXT) || CONTEXT
  if (!url) return { url, context, models: [] }
  try {
    return { url, context, models: await modelsAt(url, process.env.LOCAL_MODEL_KEY || '') }
  } catch (e) {
    return { url, context, models: [], error: e instanceof Error ? e.message : String(e) }
  }
}

/** Saved only if it answers and has a model. The key is what's typed now, never one kept for another address. */
export async function setLocalServer(typed: string, key: string, context: number): Promise<LocalServer> {
  const url = serverAddress(typed)
  const k = checkKey(key.trim())
  if (!Number.isInteger(context) || context < 4096 || context > 10_000_000) throw new Error('The context size is a number of tokens, 4096 or more')
  const models = await modelsAt(url, k)
  if (!models.length) throw new Error('The server has no models yet: add one to it first')
  setEnv({ LOCAL_MODEL_URL: url, LOCAL_MODEL_KEY: k, LOCAL_MODEL_CONTEXT: String(context) })
  return { url, context, models }
}

export const removeLocalServer = () => setEnv({ LOCAL_MODEL_URL: '', LOCAL_MODEL_KEY: '', LOCAL_MODEL_CONTEXT: '' })
