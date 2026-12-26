// Voice's choice and keys from the page (Settings → Voice): written to the data folder's .env (mode 600,
// next to the push keys; docker/start loads it) and used at once, without a restart. A key never goes
// back to the browser. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '#/server/paths.server'
import { PROVIDERS, chosen, isSetUp } from '#/server/voice-providers.server'
import type { Choice, ProviderId } from '#/server/voice-providers.server'

const ENV = () => path.join(ROOT, '.env')

/** A value for .env, which docker/start reads as shell: quoted unless it's plain, so a `$` in it is only a `$`. */
const shellValue = (s: string) => (/^[\w.:/+=@%-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

/** Sets these names in .env and here; an empty value takes the name out. */
export function setEnv(values: Record<string, string>) {
  let text = ''
  try {
    text = fs.readFileSync(ENV(), 'utf8')
  } catch {
    // no .env yet
  }
  const lines = text.split('\n').filter((l) => !Object.keys(values).some((k) => l.startsWith(`${k}=`)))
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  for (const [k, v] of Object.entries(values)) if (v) lines.push(`${k}=${shellValue(v)}`)
  lines.push('')
  const tmp = `${ENV()}.${process.pid}.tmp`
  fs.writeFileSync(tmp, lines.join('\n'), { mode: 0o600 })
  fs.renameSync(tmp, ENV())
  for (const [k, v] of Object.entries(values)) {
    if (v) process.env[k] = v
    else delete process.env[k]
  }
}

export function checkKey(key: string) {
  if (key.length > 500 || /\s/.test(key)) throw new Error('That doesn’t look like a key (no spaces or line breaks)')
  return key
}

/** A provider's key, new or in place of the old one; it's the one used from now on. */
export function setVoiceKey(id: ProviderId, key: string) {
  const k = checkKey(key.trim())
  if (!k) throw new Error('Paste the key')
  setEnv({ [PROVIDERS[id].keyVar]: k, VOICE_PROVIDER: id })
}

/** The key for pi's web search (lib/websearch.py reads it from .env at each search); '' forgets it. */
export const setSearchKey = (key: string) => setEnv({ EXA_API_KEY: checkKey(key.trim()) })

/** A server of your own: the key is what's typed now (none: no key), never one kept for another address. */
export function setCustomVoice(url: string, model: string, key: string) {
  const u = url.trim().replace(/\/+$/, '').replace(/\/audio\/transcriptions$/, '')
  if (!/^https?:\/\/\S+$/.test(u) || !URL.canParse(u)) throw new Error('The address starts with http:// or https://')
  const m = model.trim()
  if (!m || /\s/.test(m)) throw new Error('Name the model (no spaces)')
  setEnv({ CUSTOM_VOICE_URL: u, CUSTOM_VOICE_MODEL: m, CUSTOM_VOICE_KEY: checkKey(key.trim()), VOICE_PROVIDER: 'custom' })
}

/** Forgets a provider's key. If it was the one in use: no mic until another is chosen. */
export function removeVoiceKey(id: ProviderId) {
  const used = chosen() === id
  setEnv({
    [PROVIDERS[id].keyVar]: '',
    ...(id === 'custom' ? { CUSTOM_VOICE_URL: '', CUSTOM_VOICE_MODEL: '' } : {}),
    ...(used ? { VOICE_PROVIDER: 'device' } : {}),
  })
}

/** Switches to one already set up, or to the device's own dictation. */
export function switchVoice(choice: Choice) {
  if (choice !== 'device' && !isSetUp(choice)) throw new Error('Add its key first')
  setEnv({ VOICE_PROVIDER: choice })
}
