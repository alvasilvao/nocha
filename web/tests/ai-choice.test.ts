// Which AI is in use (server/claude-login.server.ts aiState): none until someone picks or signs in to one.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { aiState, chooseEngine } from '#/server/claude-login.server'
import { ROOT } from '#/server/paths.server'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocha-ai-'))
const toml = path.join(ROOT, 'nocha.toml')
const before = fs.existsSync(toml) ? fs.readFileSync(toml, 'utf8') : null
const says = (name: string, answer: unknown) => {
  const p = path.join(dir, name)
  fs.writeFileSync(p, `#!/bin/sh\necho '${JSON.stringify(answer)}'\n`, { mode: 0o755 })
  return p
}

beforeEach(() => {
  fs.mkdirSync(ROOT, { recursive: true })
  fs.writeFileSync(toml, 'notes = "/notes"\n')
  process.env.CLAUDE_LOGIN = says('claude', { loggedIn: false })
  process.env.PI_LOGIN = says('pi', { loggedIn: [], models: {} })
})
afterAll(() => {
  delete process.env.CLAUDE_LOGIN
  delete process.env.PI_LOGIN
  if (before === null) fs.rmSync(toml, { force: true })
  else fs.writeFileSync(toml, before)
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('the AI in use', () => {
  it('is none on a new install', async () => {
    expect(await aiState()).toMatchObject({ choice: null, claude: false })
  })

  it('is none when another is signed in but not picked', async () => {
    process.env.PI_LOGIN = says('pi', { loggedIn: ['openai-codex'], models: { 'openai-codex': ['m'] } })
    expect((await aiState()).choice).toBeNull()
  })

  it('is Claude when it’s signed in and nothing was ever picked', async () => {
    process.env.CLAUDE_LOGIN = says('claude', { loggedIn: true })
    expect(await aiState()).toMatchObject({ choice: { engine: 'claude', model: '' }, claude: true })
  })

  it('is the one picked', async () => {
    await chooseEngine({ engine: 'pi', model: 'openai-codex/m' })
    expect((await aiState()).choice).toEqual({ engine: 'pi', model: 'openai-codex/m' })
    await chooseEngine({ engine: 'claude', model: 'opus' })
    expect((await aiState()).choice).toEqual({ engine: 'claude', model: 'opus' })
    await chooseEngine({ engine: 'claude', model: '' })
    expect((await aiState()).choice).toEqual({ engine: 'claude', model: '' })
  })
})
