// The models to choose again after a change of AI (server/ai-models.server.ts), through the real bin/ai-models,
// bin/agent and bin/ai-config on this test's data folder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { agentsPage } from '#/server/agents.server'
import { modelReview, setModels } from '#/server/ai-models.server'
import { chooseEngine } from '#/server/claude-login.server'
import { ROOT } from '#/server/paths.server'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nocha-models-'))
const toml = path.join(ROOT, 'nocha.toml')
const before = fs.existsSync(toml) ? fs.readFileSync(toml, 'utf8') : null
const tool = (name: string, answer: unknown) => {
  const p = path.join(dir, name)
  fs.writeFileSync(p, `#!/bin/sh\necho '${JSON.stringify(answer)}'\n`, { mode: 0o755 })
  return p
}
const job = (name: string, text: string) => {
  fs.mkdirSync(path.join(ROOT, 'jobs', name), { recursive: true })
  fs.writeFileSync(path.join(ROOT, 'jobs', name, 'job.toml'), text)
  fs.writeFileSync(path.join(ROOT, 'jobs', name, 'prompt.md'), 'Do it.\n')
}

beforeAll(() => {
  process.env.CLAUDE_LOGIN = tool('claude', { loggedIn: true })
  process.env.PI_LOGIN = tool('pi', { loggedIn: ['openai'], models: { openai: ['big', 'small'] } })
  job('brief', 'label = "Brief"\nmodel = "haiku"\n')
  job('scout', 'label = "Scout"\nmodel = "opus"\n')
})
afterAll(() => {
  delete process.env.CLAUDE_LOGIN
  delete process.env.PI_LOGIN
  if (before === null) fs.rmSync(toml, { force: true })
  else fs.writeFileSync(toml, before)
  for (const j of ['brief', 'scout']) fs.rmSync(path.join(ROOT, 'jobs', j), { recursive: true, force: true })
  fs.rmSync(dir, { recursive: true, force: true })
})

it('lists them after a switch, and sets what’s approved', async () => {
  expect(await modelReview()).toEqual([])
  await chooseEngine({ engine: 'pi', model: 'openai/big' })
  expect((await modelReview()).map((r) => [r.key, r.was, r.why])).toEqual([['job:brief', 'haiku', 'switched'], ['job:scout', 'opus', 'switched']])
  expect(await setModels([{ key: 'job:brief', model: 'openai/small' }, { key: 'job:scout', model: '' }, { key: 'job:nope', model: 'openai/big' }])).toEqual([])
  const jobs = (await agentsPage()).agents[0].jobs
  expect(jobs.map((j) => [j.name, j.model, j.models]).sort()).toEqual([['brief', 'openai/small', ['haiku', 'openai/small']], ['scout', '', ['opus']]])
  // Back on Claude, both have what they had.
  await chooseEngine({ engine: 'claude', model: '' })
  expect(await modelReview()).toEqual([])
})
