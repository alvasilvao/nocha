// The voice key from the page (Welcome, Settings → Voice): written to the data folder's .env (mode 600,
// next to the push keys; docker/start loads it) and used at once, without
// a restart. The key never goes back to the browser. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '#/server/paths.server'

const ENV = () => path.join(ROOT, '.env')

/** A value for .env, which docker/start reads as shell: quoted unless it's plain, so a `$` in it is only a `$`. */
const shellValue = (s: string) => (/^[\w.:/+=@%-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`)

export function setVoiceKey(key: string) {
  const k = key.trim()
  if (!k) throw new Error('Paste the key')
  if (k.length > 500 || /\s/.test(k)) throw new Error('That doesn’t look like a key (no spaces or line breaks)')
  let text = ''
  try {
    text = fs.readFileSync(ENV(), 'utf8')
  } catch {
    // no .env yet
  }
  const lines = text.split('\n').filter((l) => !l.startsWith('MODEL_API_KEY='))
  while (lines.length && lines[lines.length - 1] === '') lines.pop()
  lines.push(`MODEL_API_KEY=${shellValue(k)}`, '')
  const tmp = `${ENV()}.${process.pid}.tmp`
  fs.writeFileSync(tmp, lines.join('\n'), { mode: 0o600 })
  fs.renameSync(tmp, ENV())
  process.env.MODEL_API_KEY = k
  return { keySet: true }
}

export const voiceKeySet = () => !!process.env.MODEL_API_KEY
