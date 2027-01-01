// Which AI is in use (server/ai-login.server.ts aiState): none until someone picks or signs in to one.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { aiState, chooseModel } from '#/server/ai-login.server'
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
  process.env.PI_LOGIN = says('pi', { loggedIn: [], models: {} })
})
afterAll(() => {
  delete process.env.PI_LOGIN
  if (before === null) fs.rmSync(toml, { force: true })
  else fs.writeFileSync(toml, before)
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('the AI in use', () => {
  it('is none on a new install', async () => {
    expect(await aiState()).toMatchObject({ choice: null })
  })

  it('is none when another is signed in but not picked', async () => {
    process.env.PI_LOGIN = says('pi', { loggedIn: ['openai-codex'], models: { 'openai-codex': ['m'] } })
    expect((await aiState()).choice).toBeNull()
  })

  it('requires a new choice after Claude Code and keeps unrelated settings', async () => {
    fs.appendFileSync(toml, 'engine = "claude"\nmodel = "opus"\n')
    expect((await aiState()).choice).toBeNull()
    await chooseModel({ model: 'openai-codex/m' })
    expect((await aiState()).choice).toEqual({ model: 'openai-codex/m' })
    expect(fs.readFileSync(toml, 'utf8')).toContain('notes = "/notes"')
    expect(fs.readFileSync(toml, 'utf8')).not.toContain('engine')
    await expect(chooseModel({ model: 'opus' })).rejects.toThrow()
  })
})
