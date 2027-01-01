// A sign-in with nothing to paste back (server/ai-login.server.ts): how it goes, and signing out.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { startsOn } from '#/lib/model-order'
import { cancelProviderLogin, loginProgress, signOut, startProviderLogin } from '#/server/ai-login.server'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocha-login-'))
const tool = (script: string) => {
  const p = path.join(dir, `t${Math.random()}`)
  fs.writeFileSync(p, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  process.env.PI_LOGIN = p
}
const LINK = `echo '{"url":"https://x.test","say":"","code":false,"enter":"AB-12"}'`
afterAll(() => {
  delete process.env.PI_LOGIN
  fs.rmSync(dir, { recursive: true, force: true })
})

it('is going until they have signed in, and still says so after the program has ended', async () => {
  const signed = path.join(dir, 'signed')
  tool(`${LINK}\nwhile [ ! -e '${signed}' ]; do sleep 0.05; done\necho '{"done":true,"ok":true,"said":""}'`)
  expect(await startProviderLogin('openai-codex')).toMatchObject({ enter: 'AB-12' })
  expect(loginProgress('openai-codex')).toEqual({ going: true })
  fs.writeFileSync(signed, '')
  await vi.waitFor(() => expect(loginProgress('openai-codex')).toEqual({ going: false, ok: true, said: '' }))
  await new Promise((r) => setTimeout(r, 200))
  expect(loginProgress('openai-codex')).toMatchObject({ ok: true })
  expect(loginProgress('xai')).toMatchObject({ going: false, ok: false })
})

it('forgets one that was cancelled', async () => {
  tool(`${LINK}\nexec sleep 20`)
  await startProviderLogin('xai')
  cancelProviderLogin()
  await new Promise((r) => setTimeout(r, 100))
  expect(loginProgress('xai')).toMatchObject({ going: false, ok: false, said: expect.stringContaining('interrupted') })
})

it('says when signing out didn’t work, or left it signed in', async () => {
  tool(`echo '{"done":true,"ok":false,"said":"no"}'`)
  await expect(signOut('xai')).rejects.toThrow('no')
  const says = (loggedIn: string) => tool(`[ "$1" = logout ] && echo '{"done":true,"ok":true,"said":""}' || echo '{"loggedIn":[${loggedIn}]}'`)
  says('"xai"')
  await expect(signOut('xai')).rejects.toThrow('still signed in')
  says('')
  await signOut('xai')
})

it('starts ChatGPT on its newest Sol and Claude on its newest Sonnet, the others on their first', () => {
  expect(startsOn('openai-codex', ['gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-6.2-sol', 'gpt-6.3-astra'])).toBe('gpt-6.2-sol')
  expect(startsOn('openai-codex', ['gpt-7'])).toBe('gpt-7')
  expect(startsOn('anthropic', ['claude-fable-5', 'claude-sonnet-5', 'claude-sonnet-5-6', 'claude-opus-5-6'])).toBe('claude-sonnet-5-6')
  expect(startsOn('xai', ['grok-4.3', 'grok-4.7'])).toBe('grok-4.3')
  expect(startsOn('xai', [])).toBeUndefined()
})
