// Voice's choice (nocha.toml's [voice]) and keys from the page (Settings → Voice): keys are written to Nocha's keys file
// (KEYS: in Docker, not in the space; mode 600, next to the push keys; docker/start loads it) and used at once, without a restart. A key never goes
// back to the browser. Server only.
import fs from 'node:fs'
import { keepVoiceProvider } from '#/server/notes-place.server'
import { KEYS } from '#/server/paths.server'
import { PROVIDERS, chosen, isSetUp } from '#/server/voice-providers.server'
import type { Choice, ProviderId } from '#/server/voice-providers.server'

/** A value for the keys file, which docker/start reads as shell: quoted unless it's plain, so a `$` in it is only a `$`. */
const shellValue = (s: string) => (/^[\w.:/+=@%-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

/** Sets these names in the keys file and here; an empty value takes the name out. */
export function setEnv(values: Record<string, string>) {
  let text = ''
  try {
    text = fs.readFileSync(KEYS, 'utf8')
  } catch {
    // none yet
  }
  const lines = text.split('\n').filter((l) => !Object.keys(values).some((k) => l.startsWith(`${k}=`)))
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  for (const [k, v] of Object.entries(values)) if (v) lines.push(`${k}=${shellValue(v)}`)
  lines.push('')
  const tmp = `${KEYS}.${process.pid}.tmp`
  fs.writeFileSync(tmp, lines.join('\n'), { mode: 0o600 })
  fs.renameSync(tmp, KEYS)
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
  setEnv({ [PROVIDERS[id].keyVar]: k })
  keepVoiceProvider(id)
}

/** The key for pi's web search (lib/websearch.py reads it from the keys file at each search); '' forgets it. */
export const setSearchKey = (key: string) => setEnv({ EXA_API_KEY: checkKey(key.trim()) })

/** A server of your own: the key is what's typed now (none: no key), never one kept for another address. */
export function setCustomVoice(url: string, model: string, key: string) {
  const u = url.trim().replace(/\/+$/, '').replace(/\/audio\/transcriptions$/, '')
  if (!/^https?:\/\/\S+$/.test(u) || !URL.canParse(u)) throw new Error('The address starts with http:// or https://')
  const m = model.trim()
  if (!m || /\s/.test(m)) throw new Error('Name the model (no spaces)')
  setEnv({ CUSTOM_VOICE_URL: u, CUSTOM_VOICE_MODEL: m, CUSTOM_VOICE_KEY: checkKey(key.trim()) })
  keepVoiceProvider('custom')
}

/** Forgets a provider's key. If it was the one in use: no mic until another is chosen. */
export function removeVoiceKey(id: ProviderId) {
  const used = chosen() === id
  setEnv({
    [PROVIDERS[id].keyVar]: '',
    ...(id === 'custom' ? { CUSTOM_VOICE_URL: '', CUSTOM_VOICE_MODEL: '' } : {}),
  })
  if (used) keepVoiceProvider('device')
}

/** Switches to one already set up, or to the device's own dictation. */
export function switchVoice(choice: Choice) {
  if (choice !== 'device' && !isSetUp(choice)) throw new Error('Add its key first')
  keepVoiceProvider(choice)
}
