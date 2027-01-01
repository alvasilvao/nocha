// The voice key from the page (server/voice-key.server.ts): into Nocha's keys file (the data folder's .env in tests),
// mode 600, the other lines kept, used at once. Which one is used is in nocha.toml.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOT, checkConfig } from '#/server/paths.server'
import { removeVoiceKey, setCustomVoice, setVoiceKey, switchVoice } from '#/server/voice-key.server'
import { chosen, voiceProvider } from '#/server/voice-providers.server'

describe('voice key', () => {
  it('writes .env, keeps its other lines, and is used at once', () => {
    fs.mkdirSync(ROOT, { recursive: true })
    const env = path.join(ROOT, '.env')
    const before = process.env.MODEL_API_KEY
    fs.writeFileSync(env, 'VAPID_PUBLIC_KEY=abc\nMODEL_API_KEY=old\n')
    setVoiceKey('muse', '  sk-new  ')
    expect(fs.readFileSync(env, 'utf8')).toBe('VAPID_PUBLIC_KEY=abc\nMODEL_API_KEY=sk-new\n')
    expect(fs.readFileSync(path.join(ROOT, 'nocha.toml'), 'utf8')).toMatch(/\[voice\]\nprovider = "muse"\n/)
    expect(() => checkConfig()).not.toThrow()
    expect(fs.statSync(env).mode & 0o777).toBe(0o600)
    expect(process.env.MODEL_API_KEY).toBe('sk-new')
    // docker/start reads .env as shell: whatever the key holds, it's only text there.
    for (const key of ['abc$HOME', '$(touch${IFS}x)', "a'b`id`", 'a"b\\\\c&d;e#f']) {
      setVoiceKey('muse', key)
      const read = execFileSync('bash', ['-c', 'set -euo pipefail; set -a; . "$1"; printf %s "$MODEL_API_KEY"', '-', env], { encoding: 'utf8' })
      expect(read).toBe(key)
    }
    expect(() => setVoiceKey('muse', 'two words')).toThrow(/doesn’t look like a key/)
    expect(() => setVoiceKey('muse', '')).toThrow(/Paste/)
    if (before === undefined) delete process.env.MODEL_API_KEY
    else process.env.MODEL_API_KEY = before
  })

  it('switches, replaces and removes; removing the one in use leaves no mic', () => {
    fs.mkdirSync(ROOT, { recursive: true })
    const env = path.join(ROOT, '.env')
    fs.writeFileSync(env, 'VAPID_PUBLIC_KEY=abc\n')
    setVoiceKey('muse', 'one')
    setVoiceKey('groq', 'two')
    expect(voiceProvider()).toBe('groq')
    switchVoice('muse')
    removeVoiceKey('muse')
    // Groq still has its key, but recordings don't go there unasked.
    expect(chosen()).toBe('device')
    expect(voiceProvider()).toBeNull()
    expect(() => switchVoice('openai')).toThrow(/key first/)
    setCustomVoice('http://box:8000/v1/audio/transcriptions/', 'whisper', 'secret')
    setCustomVoice('http://other:8000/v1', 'whisper', '')
    // The key typed for one address isn't sent to another.
    expect(fs.readFileSync(env, 'utf8')).not.toContain('secret')
    expect(fs.readFileSync(env, 'utf8')).toContain('CUSTOM_VOICE_URL=http://other:8000/v1\n')
    expect(() => setCustomVoice('box:8000', 'whisper', '')).toThrow(/http/)
    removeVoiceKey('custom')
    removeVoiceKey('groq')
    expect(fs.readFileSync(env, 'utf8')).toBe('VAPID_PUBLIC_KEY=abc\n')
    expect(fs.readFileSync(path.join(ROOT, 'nocha.toml'), 'utf8').match(/provider = .*/g)).toEqual(['provider = "device"'])
  })
})
