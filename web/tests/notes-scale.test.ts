// What doesn't grow with the vault: the tree isn't built again on an edit of a note's text, a note's
// URL is found without a sort, a rename doesn't scan the vault per link.
import { describe, expect, it } from 'vitest'
import { bySlug, hashOf, notesVersion, renameNote, resolve, saveNote, treeVersion } from '#/server/notes.server'
import { cachedTree } from '#/server/notes-tree.server'
import { read, vault } from './helpers'

describe('the notes tree', () => {
  it('stays the same while a note is typed in, and changes when what it shows does', () => {
    vault({ A: 'one', 'Work/B': 'two' })
    const t0 = treeVersion()
    const first = cachedTree()
    const v0 = notesVersion()
    saveNote('A', 'one and more text', hashOf('one'))
    expect(notesVersion()).toBeGreaterThan(v0) // editors still learn of it (getNotesTree's version)
    expect(treeVersion()).toBe(t0)
    expect(cachedTree()).toBe(first)
    saveNote('A', 'now with a #tag', hashOf('one and more text'))
    expect(treeVersion()).toBeGreaterThan(t0)
    expect(cachedTree().tree.tags.map((t) => t.tag)).toContain('tag')
  })

  it('changes when a note is added or gone', () => {
    vault({ A: '' })
    const t0 = treeVersion()
    vault({ A: '', C: '' })
    expect(treeVersion()).toBeGreaterThan(t0)
    expect(cachedTree().tree.notes.map((n) => n.id).sort()).toEqual(['A', 'C'])
  })
})

describe('bySlug', () => {
  it('finds a note by its URL, the first by name when two share one', () => {
    vault({ 'To do': '', 'to-do': '', 'Work/Big Plan': '' })
    expect(bySlug('work/big-plan')?.id).toBe('Work/Big Plan')
    expect(bySlug('Work/Big Plan')?.id).toBe('Work/Big Plan')
    expect(bySlug('to-do')?.id).toBe(['To do', 'to-do'].sort((a, b) => a.localeCompare(b))[0])
    expect(bySlug('nowhere')).toBeUndefined()
  })
})

describe('renameNote in a bigger vault', () => {
  it('takes little time, and changes only the links to it', () => {
    const notes: Record<string, string> = { Target: '', 'Work/Target': '' }
    for (let i = 0; i < 3000; i++) notes[`F${i % 30}/N${i}`] = `[[N${(i + 1) % 3000}]] [[F${i % 7}/N${i % 7}]] [[Elsewhere ${i}]]`
    notes['Links/Here'] = '[[Target]] and [[Work/Target]]'
    vault(notes)
    const t = performance.now()
    renameNote('Target', 'Renamed')
    expect(performance.now() - t).toBeLessThan(2000) // was about 1.5 s at 2,000 notes, quadratic
    expect(read('Links/Here')).toBe('[[Renamed]] and [[Work/Target]]')
    expect(resolve('Renamed')?.id).toBe('Renamed')
  })
})

describe('a change to one note', () => {
  it('is read by itself, without a walk of the vault', async () => {
    const { default: fs } = await import('node:fs')
    const { vi } = await import('vitest')
    const { refresh, createNote } = await import('#/server/notes.server')
    vault({ A: 'one', 'Work/B': 'two #x' })
    const walks = vi.spyOn(fs, 'readdirSync')
    try {
      saveNote('Work/B', 'two #y', hashOf('two #x'))
      expect(refresh().get('Work/B')?.tags).toEqual(['y'])
      expect(walks).not.toHaveBeenCalled()
      // A new note in a new folder: walked (the folder must be found and watched).
      createNote('New/C', '')
      expect(refresh().has('New/C')).toBe(true)
      expect(walks).toHaveBeenCalled()
    } finally {
      walks.mockRestore()
    }
  })

  it('made outside Nocha reaches the index through the watcher', async () => {
    const { default: fs } = await import('node:fs')
    const path = await import('node:path')
    const { refresh, NOTES_DIR } = await import('#/server/notes.server')
    vault({ A: 'one' })
    fs.writeFileSync(path.join(NOTES_DIR, 'A.md'), 'edited outside #o')
    await new Promise((r) => setTimeout(r, 700))
    expect(refresh().get('A')?.tags).toEqual(['o'])
  })
})
