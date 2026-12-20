// Choosing where the notes are (server/notes-place.server.ts): browsing stays inside its roots and away
// from hidden folders and Nocha's own; using a folder writes nocha.toml's `notes` (the restart stubbed).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { browse, chooseFolder, makeFolder } from '#/server/notes-place.server'
import { ROOT } from '#/server/paths.server'

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'notes-place-')))
process.env.NOCHA_BROWSE_ROOTS = base
fs.mkdirSync(path.join(base, 'Vault', '.obsidian'), { recursive: true })
fs.writeFileSync(path.join(base, 'Vault', 'a.md'), '# a')
fs.writeFileSync(path.join(base, 'Vault', 'b.md'), '# b')
fs.mkdirSync(path.join(base, 'Other'))
fs.mkdirSync(path.join(base, '.secret'))

describe('choosing the notes folder', () => {
  it('browses inside its roots, vaults first, hidden folders left out', () => {
    const b = browse(base)
    expect(b.path).toBe(base)
    expect(b.parent).toBeNull()
    expect(b.folders.map((f) => f.name)).toEqual(['Vault', 'Other'])
    expect(b.folders[0]).toMatchObject({ vault: true, notes: 2 })
    expect(browse(path.join(base, 'Vault')).parent).toBe(base)
    // Outside the roots, or hidden: back to the first root.
    expect(browse('/etc').path).toBe(base)
    expect(browse(path.join(base, '.secret')).path).toBe(base)
  })

  it('makes a folder, and refuses odd names', () => {
    expect(makeFolder(base, 'Fresh').path).toBe(path.join(base, 'Fresh'))
    expect(() => makeFolder(base, '../x')).toThrow(/folder name/)
    expect(() => makeFolder('/etc', 'x')).toThrow(/Not a place/)
  })

  it('writes nocha.toml’s notes and restarts; refuses the root and outside', () => {
    fs.mkdirSync(ROOT, { recursive: true })
    fs.writeFileSync(path.join(ROOT, 'nocha.toml'), 'notes = "/old"\nhosts = []\n')
    let restarted = false
    const r = chooseFolder(path.join(base, "Vault"), () => {
      restarted = true
    })
    expect(r).toEqual({ path: path.join(base, 'Vault'), restarting: true })
    expect(restarted).toBe(true)
    expect(fs.readFileSync(path.join(ROOT, 'nocha.toml'), 'utf8')).toBe(`notes = "${path.join(base, 'Vault')}"\nhosts = []\n`)
    expect(() => chooseFolder(base, () => {})).toThrow(/inside it/)
    expect(() => chooseFolder('/etc', () => {})).toThrow(/Not a place/)
  })
})
