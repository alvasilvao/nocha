// A note's aliases (its frontmatter's `aliases:`): found by them in search, the switcher and after [[.
import { describe, expect, it } from 'vitest'
import { closeNames, namesUnder } from '#/lib/find-names'
import { nameMenu } from '#/lib/name-menu'
import { aliasesOf } from '#/lib/properties'
import { rank, switchItems } from '#/lib/switcher'
import { hashOf, refresh, resolve, saveNote, searchNotes } from '#/server/notes.server'
import { cachedTree, treeSince } from '#/server/notes-tree.server'
import { changeNotes } from '#/lib/tree-changes'
import { vault } from './helpers'

const fm = (lines: string) => `---\n${lines}\n---\ntext`

describe('a note’s aliases', () => {
  it('are read as Obsidian writes them', () => {
    expect(aliasesOf(fm('aliases: [Kate, "Smith, Kate", \'K.\']'))).toEqual(['Kate', 'Smith, Kate', 'K.'])
    expect(aliasesOf(fm('aliases:\n  - Kate\n  - "Kate: the first"\ntags: [a]'))).toEqual(['Kate', 'Kate: the first'])
    expect(aliasesOf(fm('aliases:\n- Kate\n- Kate'))).toEqual(['Kate'])
    expect(aliasesOf(fm('alias: Kate O\'Hara'))).toEqual(["Kate O'Hara"])
    expect(aliasesOf('---\r\naliases: [Kate]\r\n---\r\ntext')).toEqual(['Kate'])
    for (const none of [fm('aliases: []'), fm('aliases:'), fm('tags: [aliases]'), 'aliases: [Kate]']) expect(aliasesOf(none)).toEqual([])
  })
})

const catherine = { id: 'People/Catherine', title: 'Catherine', folder: 'People', aliases: ['Kate', 'a|b'] }
const bike = { id: 'Kate’s bike', title: 'Kate’s bike', folder: '' }

describe('finding a note by an alias', () => {
  it('in the switcher, saying which', () => {
    const [first, second] = rank(switchItems([], [bike, catherine]), 'kate')
    expect(first).toMatchObject({ label: 'Catherine', detail: 'Alias: Kate · People' })
    expect(second.label).toBe('Kate’s bike')
    expect(rank(switchItems([], [catherine]), 'cath')[0].detail).toBe('People')
  })

  it('in the lists by name, and when a letter is wrong', () => {
    expect(namesUnder('', 'kate', { notes: [bike, catherine], folders: [] }).notes).toEqual([catherine, bike])
    expect(closeNames('kaet', { notes: [catherine], folders: [], channels: [] }).map((c) => c.name)).toEqual(['Catherine'])
  })

  it('in a reply: the link goes to the note and reads as the alias', () => {
    const write = (typed: string, notes = [catherine]) => nameMenu(`[[${typed}`, typed.length + 2, [], { notes })?.rows.map((r) => r.write)
    expect(write('kat')).toEqual(['[[Catherine|Kate]]'])
    expect(write('cath')).toEqual(['[[Catherine]]'])
    expect(write('a|b')).toBeUndefined()
    expect(write('kate', [catherine, { id: 'Old/Catherine', title: 'Catherine', folder: 'Old', aliases: [] }])).toEqual(['[[People/Catherine|Kate]]'])
  })

  it('in search, as by its name; the link by the alias alone finds nothing, as in Obsidian', () => {
    vault({ Diary: 'kate kate kate kate', 'People/Catherine': fm('aliases: [Kate]') })
    expect(searchNotes('kate').map((h) => h.id)).toEqual(['People/Catherine', 'Diary'])
    expect(resolve('Kate')).toBeUndefined()
  })
})

it('an alias written or taken out reaches the pages that hold the notes', () => {
  vault({ A: 'x', B: 'y' })
  const { tree, hash } = cachedTree()
  expect(tree.notes[0]).not.toHaveProperty('aliases')
  saveNote('A', fm('aliases: [Kate]'), hashOf('x'))
  refresh()
  const { change } = treeSince(hash)!
  expect(changeNotes(tree.notes, change)).toEqual(cachedTree().tree.notes)
  expect(cachedTree().tree.notes.find((n) => n.id === 'A')?.aliases).toEqual(['Kate'])
})
