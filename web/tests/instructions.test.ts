// Settings → Instructions: Nocha's default until I change it, then the vault's own file (server/instructions.server.ts).
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { instructions, keepInstructions, resetInstructions, restoreInstructions, saveInstructions } from '#/server/instructions.server'
import { NOTES_DIR } from '#/server/notes.server'
import { ROOT } from '#/server/paths.server'

const OURS = path.join(NOTES_DIR, '.claude', 'AGENTS.md')
const BASE = path.join(ROOT, 'state', 'instructions', 'base.md')

beforeEach(() => {
  for (const f of [path.dirname(OURS), path.join(NOTES_DIR, 'AGENTS.md'), path.dirname(BASE)]) fs.rmSync(f, { recursive: true, force: true })
})

describe('instructions for the notes', () => {
  it('starts on the default, with this vault’s folders and no file made', () => {
    const now = instructions()
    expect(now).toMatchObject({ file: null, also: null, newDefault: null, canRestore: false })
    expect(now.text).toContain('`Daily/YYYY-MM-DD.md`')
    expect(fs.existsSync(OURS)).toBe(false)
  })

  it('saves mine, resets to the default, and brings mine back', () => {
    const mine = saveInstructions('Be brief.', instructions().hash)
    expect(mine).toMatchObject({ text: 'Be brief.\n', file: path.join('.claude', 'AGENTS.md'), newDefault: null })
    const reset = resetInstructions(mine.hash)
    expect(reset).toMatchObject({ file: null, canRestore: true })
    expect(fs.existsSync(OURS)).toBe(false)
    expect(restoreInstructions().text).toBe('Be brief.\n')
    expect(() => restoreInstructions()).toThrow(/already/)
  })

  it('says when Nocha has a new default, until I keep mine', () => {
    saveInstructions('Be brief.', instructions().hash)
    fs.writeFileSync(BASE, 'An older default\n')
    expect(instructions().newDefault).toContain('`Research/`')
    expect(keepInstructions()).toMatchObject({ text: 'Be brief.\n', newDefault: null })
  })

  it('changes the AGENTS.md that’s there, and says when there are two', () => {
    fs.writeFileSync(path.join(NOTES_DIR, 'AGENTS.md'), 'Mine\n')
    expect(saveInstructions('Mine, better', instructions().hash).file).toBe('AGENTS.md')
    expect(fs.existsSync(OURS)).toBe(false)
    fs.mkdirSync(path.dirname(OURS), { recursive: true })
    fs.writeFileSync(OURS, 'Two\n')
    expect(instructions()).toMatchObject({ text: 'Two\n', also: 'AGENTS.md' })
  })

  it('refuses an empty text, one changed elsewhere, and a file that’s a link', () => {
    const { hash } = instructions()
    expect(() => saveInstructions('  ', hash)).toThrow(/empty/)
    expect(() => saveInstructions('x'.repeat(30_001), hash)).toThrow(/too long/)
    saveInstructions('From the phone', hash)
    expect(() => saveInstructions('From the computer', hash)).toThrow(/somewhere else/)
    expect(() => resetInstructions(hash)).toThrow(/somewhere else/)
    fs.rmSync(OURS)
    fs.symlinkSync(path.join(ROOT, 'nocha.toml'), OURS)
    expect(() => instructions()).toThrow(/is a link/)
  })
})
