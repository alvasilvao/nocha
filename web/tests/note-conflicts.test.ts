// The conflict log (server/note-conflicts.server.ts): one line per edit that couldn't be merged.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { recordConflict } from '#/server/note-conflicts.server'

describe('conflict log', () => {
  it('appends one checked line per conflict', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'conflicts-')), 'logs', 'note-conflicts.jsonl')
    recordConflict({ at: 1, note: 'Daily/2026-12-19', where: 'save', why: 'clash', dev: 'iphone', build: 'abc', clash: { base: ['b'], mine: ['B1'], theirs: ['x'.repeat(500)] } }, file)
    recordConflict({ at: 2, note: 'A', where: 'draft', why: 'no-base', dev: 'Not A Device!' }, file)
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ note: 'Daily/2026-12-19', where: 'save', why: 'clash', dev: 'iphone', clash: { base: ['b'], mine: ['B1'] } })
    expect(lines[0].clash.theirs[0]).toHaveLength(300)
    expect(lines[1].dev).toBeUndefined()
  })
})
