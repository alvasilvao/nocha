// Running a bin/ tool (server/bin.server.ts): its output, or its own words as the error.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { draftAgent } from '#/server/agents.server'
import { runBin } from '#/server/bin.server'

const tool = (script: string) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nocha-bin-')), 'tool')
  fs.writeFileSync(f, `#!/bin/sh\n${script}\n`, { mode: 0o755 })
  return f
}

it('gives what it printed, its arguments never read by a shell', async () => {
  expect(await runBin(tool('printf "%s|" "$@"'), ['a b', '$(id)'], 5000)).toBe('a b|$(id)|')
})

it('fails with what it said, without the mark in front', async () => {
  await expect(runBin(tool('echo out; echo "✗ no agent \\`x\\`" >&2; exit 1'), [], 5000)).rejects.toThrow(/^no agent `x`$/)
  await expect(runBin(tool('echo "nocha-runs: no job x" >&2; exit 1'), [], 5000)).rejects.toThrow(/^no job x$/)
  await expect(runBin(tool('echo "jobs/x: bad" >&2; exit 1'), [], 5000)).rejects.toThrow(/^jobs\/x: bad$/)
  await expect(runBin(tool('exit 3'), [], 5000)).rejects.toThrow(/Command failed/)
})

it('finds a tool by its name in bin/', async () => {
  expect(JSON.parse(await runBin('job-info', ['--templates'], 20_000))).not.toHaveLength(0)
})

it('an agent’s draft needs words', async () => {
  await expect(draftAgent({ messages: [{ role: 'user', text: '  ' }], draft: null })).rejects.toThrow(/Say who/)
})
