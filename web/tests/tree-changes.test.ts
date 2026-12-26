// The notes tree sent again as what changed (lib/tree-changes.ts, server/notes-tree.server.ts treeSince); and what's kept of links as notes change.
import { describe, expect, it } from 'vitest'
import { changeNotes, notesChange } from '#/lib/tree-changes'
import { backlinksOf, createNote, hashOf, renameNote, saveNote, trashNote } from '#/server/notes.server'
import { cachedTree, treeSince } from '#/server/notes-tree.server'
import { vault } from './helpers'

const note = (id: string) => ({ id, title: id, folder: '' })

describe('the notes that changed', () => {
  it('are the ones gone and the ones added at the end; anything else is no change to send', () => {
    const was = ['a', 'b', 'c'].map(note)
    const now = ['a', 'c', 'd'].map(note)
    const change = notesChange(['a', 'b', 'c'], now)!
    expect(change).toEqual({ gone: ['b'], added: [note('d')] })
    expect(changeNotes(was, change)).toEqual(now)
    expect(changeNotes(was, notesChange(['a', 'b', 'c'], was)!)).toBe(was)
    expect(notesChange(['a', 'b', 'c'], ['b', 'a', 'c'].map(note))).toBeNull()
    expect(notesChange([], now)).toEqual({ gone: [], added: now })
  })

  it('make the tree a page holds the one now, through notes made, renamed, deleted and tagged', () => {
    vault({ A: 'one', 'Work/B': 'two', 'Work/C': 'three' })
    const { tree, hash } = cachedTree()
    createNote('Work/D', '')
    cachedTree()
    renameNote('A', 'A2')
    cachedTree()
    trashNote('Work/B')
    cachedTree()
    saveNote('Work/C', 'three #tag', hashOf('three'))
    const { change, ...rest } = treeSince(hash)!
    expect({ ...rest, notes: changeNotes(tree.notes, change) }).toEqual(cachedTree().tree)
    expect(change.added.map((n) => n.id).sort()).toEqual(['A2', 'Work/D'])
    expect(treeSince('unknown')).toBeNull()
  })
})

it('backlinks follow links written, taken out, by path or by name, and a note that takes the name', () => {
  vault({ 'Work/Plan': '', One: '[[plan]] and [[Plan.md]]', Two: '[[Work/Plan#Now|it]]', Three: 'nothing' })
  const to = (id: string) => backlinksOf(id).map((e) => e.id).sort()
  expect(to('Work/Plan')).toEqual(['One', 'Two'])
  saveNote('Three', '[[PLAN]]', hashOf('nothing'))
  saveNote('Two', 'gone', hashOf('[[Work/Plan#Now|it]]'))
  expect(to('Work/Plan')).toEqual(['One', 'Three'])
  // A shorter path with that name: links by name are to it now.
  createNote('Plan', '')
  expect(to('Plan')).toEqual(['One', 'Three'])
  expect(to('Work/Plan')).toEqual([])
  trashNote('Plan')
  trashNote('One')
  expect(to('Work/Plan')).toEqual(['Three'])
})
