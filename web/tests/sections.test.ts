// My own sections in the side panel (server/sections.server.ts): a channel in one at most, notes and folders in
// several; what's in them follows renames, deletes and Undo.
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { renameFolder, renameNote, trashFolder, trashNote } from '#/server/notes.server'
import { createSection, deleteSection, orderSection, orderSections, panelSections, renameSection, restoreSection, sections, setInSection } from '#/server/sections.server'
import { restoreTrashed } from '#/server/trash.server'
import { vault } from './helpers'

const channel = (ref: string) => ({ kind: 'channel' as const, ref })
const note = (ref: string) => ({ kind: 'note' as const, ref })
const folder = (ref: string) => ({ kind: 'folder' as const, ref })
/** Each section as its name and what's in it. */
const all = () => sections().map((s) => [s.name, ...s.items.map((i) => i.ref)])

beforeEach(() => {
  db.exec('DELETE FROM sections; DELETE FROM stars; DELETE FROM settings')
  vault({ 'Work/Plan': 'x', 'Work/Sub/Deep': 'y', 'Workshop/Other': 'z' })
})

describe('sections', () => {
  it('has a channel in one only, a note in several, each once', () => {
    const a = createSection('A', channel('football'))
    const b = createSection('B')
    setInSection(a, note('Work/Plan'), true)
    setInSection(b, note('Work/Plan'), true)
    setInSection(b, note('Work/Plan'), true)
    setInSection(b, channel('football'), true)
    expect(all()).toEqual([['A', 'Work/Plan'], ['B', 'Work/Plan', 'football']])
    setInSection(b, channel('football'), false)
    expect(all()[1]).toEqual(['B', 'Work/Plan'])
    expect(() => setInSection(9999, note('Work/Plan'), true)).toThrow(/gone/)
  })

  it('has a DM in several, as a note, also after Undo', () => {
    const a = createSection('A', channel('dm-tutor'))
    const b = createSection('B', channel('dm-tutor'))
    expect(all()).toEqual([['A', 'dm-tutor'], ['B', 'dm-tutor']])
    restoreSection(deleteSection(a)!)
    expect(all()).toEqual([['A', 'dm-tutor'], ['B', 'dm-tutor']])
    setInSection(b, channel('dm-tutor'), false)
    expect(all()).toEqual([['A', 'dm-tutor'], ['B']])
  })

  it('keeps the orders dragged, and a new name', () => {
    const a = createSection('A', channel('x'))
    const b = createSection('B')
    setInSection(a, folder('Work'), true)
    setInSection(a, note('Work/Plan'), true)
    orderSection(a, [note('Work/Plan'), channel('x')])
    orderSections([b, a])
    renameSection(b, '🚴 Cycling')
    expect(all()).toEqual([['🚴 Cycling'], ['A', 'Work/Plan', 'x', 'Work']])
  })

  it('comes back as it was after Undo, but not with a channel that’s in another by then', () => {
    const a = createSection('A', channel('x'))
    setInSection(a, note('Work/Plan'), true)
    const b = createSection('B')
    const was = deleteSection(a)!
    expect(all()).toEqual([['B']])
    setInSection(b, channel('x'), true)
    restoreSection(was)
    expect(all()).toEqual([['A', 'Work/Plan'], ['B', 'x']])
    expect(deleteSection(9999)).toBeNull()
  })

  it('has Starred (0), Channels (-1) and DM agents (-2) under mine until they’re moved, then where they were put', () => {
    const a = createSection('A')
    const b = createSection('B')
    expect(panelSections()).toEqual([a, b, 0, -1, -2])
    orderSections([-2, a, -1, b, 0])
    expect(panelSections()).toEqual([-2, a, -1, b, 0])
    const c = createSection('C') // after the last of mine
    expect(panelSections()).toEqual([-2, a, -1, b, c, 0])
    orderSections([c, -1, b, a]) // without DM agents and Starred (not shown): they keep their places
    expect(panelSections()).toEqual([-2, c, -1, b, a, 0])
    expect(all()).toEqual([['C'], ['B'], ['A']])
    const was = deleteSection(b)!
    expect(panelSections()).toEqual([-2, c, -1, a, 0])
    restoreSection(was)
    expect(panelSections()).toEqual([-2, c, -1, b, a, 0])
    orderSections([9999, a, a]) // gone, and twice
    expect(panelSections()).toEqual([-2, c, -1, b, a, 0])
  })

  it('follows notes and folders renamed', () => {
    const a = createSection('A', folder('Work'))
    for (const i of [note('Work/Sub/Deep'), folder('Workshop'), channel('Work')]) setInSection(a, i, true)
    renameFolder('Work', 'Jobs')
    expect(all()).toEqual([['A', 'Jobs', 'Jobs/Sub/Deep', 'Workshop', 'Work']])
    renameNote('Jobs/Sub/Deep', 'Jobs/Shallow')
    expect(all()).toEqual([['A', 'Jobs', 'Jobs/Shallow', 'Workshop', 'Work']])
  })

  it('drops what’s deleted, and has it again, in its place, when it’s restored', () => {
    const a = createSection('A', note('Work/Plan'))
    setInSection(a, folder('Work'), true)
    setInSection(a, folder('Workshop'), true)
    const gone = trashNote('Work/Plan')!
    expect(all()).toEqual([['A', 'Work', 'Workshop']])
    restoreTrashed(gone)
    expect(all()).toEqual([['A', 'Work/Plan', 'Work', 'Workshop']])
    const dir = trashFolder('Work') as string
    expect(all()).toEqual([['A', 'Workshop']])
    restoreTrashed(dir)
    expect(all()).toEqual([['A', 'Work/Plan', 'Work', 'Workshop']])
  })
})
