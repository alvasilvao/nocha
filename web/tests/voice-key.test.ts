// The voice key from the page (server/voice-key.server.ts): into the data folder's .env, mode 600, the
// other lines kept, used at once.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOT } from '#/server/paths.server'
import { setVoiceKey } from '#/server/voice-key.server'

describe('voice key', () => {
  it('writes .env, keeps its other lines, and is used at once', () => {
    fs.mkdirSync(ROOT, { recursive: true })
    const env = path.join(ROOT, '.env')
    const before = process.env.MODEL_API_KEY
    fs.writeFileSync(env, 'VAPID_PUBLIC_KEY=abc\nMODEL_API_KEY=old\n')
    setVoiceKey('  sk-new  ')
    expect(fs.readFileSync(env, 'utf8')).toBe('VAPID_PUBLIC_KEY=abc\nMODEL_API_KEY=sk-new\n')
    expect(fs.statSync(env).mode & 0o777).toBe(0o600)
    expect(process.env.MODEL_API_KEY).toBe('sk-new')
    // docker/start reads .env as shell: whatever the key holds, it's only text there.
    for (const key of ['abc$HOME', '$(touch${IFS}x)', "a'b`id`", 'a"b\\\\c&d;e#f']) {
      setVoiceKey(key)
      const read = execFileSync('bash', ['-c', 'set -euo pipefail; set -a; . "$1"; printf %s "$MODEL_API_KEY"', '-', env], { encoding: 'utf8' })
      expect(read).toBe(key)
    }
    expect(() => setVoiceKey('two words')).toThrow(/doesn’t look like a key/)
    expect(() => setVoiceKey('')).toThrow(/Paste/)
    if (before === undefined) delete process.env.MODEL_API_KEY
    else process.env.MODEL_API_KEY = before
  })
})
