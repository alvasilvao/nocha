// A big vault's text isn't held in memory: the index keeps
// each note's name, hash, links and tags; search looks in its own cache (notes-search.server.ts);
// to-dos are read per note and kept until that note changes.
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bodyOf, fileOf, refresh, searchNotes } from '#/server/notes.server'
import { allTodos } from '#/server/todos.server'
import { vault } from './helpers'

describe('notes without their text in memory', () => {
  it('keeps no text in the index, and reads it from the file', () => {
    vault({ 'Ideas/Boat': '# Boat\n\nA wooden sailing boat, see https://example.com\n' })
    const e = refresh().get('Ideas/Boat')!
    expect(e).toBeDefined()
    expect('body' in e).toBe(false)
    expect(e.excerpt).toBe('A wooden sailing boat, see https://example.com')
    expect(e.link).toBe(true)
    expect(bodyOf(e)).toContain('wooden sailing')
  })

  it('search follows edits and deletes made outside Nocha', () => {
    vault({ 'Ideas/Boat': 'a wooden boat\n', 'Ideas/Car': 'a red car\n' })
    expect(searchNotes('wooden').map((h) => h.id)).toEqual(['Ideas/Boat'])
    fs.writeFileSync(fileOf('Ideas/Car'), 'a wooden car now\n')
    refresh({ force: true })
    expect(searchNotes('wooden').map((h) => h.id).sort()).toEqual(['Ideas/Boat', 'Ideas/Car'])
    fs.rmSync(fileOf('Ideas/Boat'))
    refresh({ force: true })
    expect(searchNotes('wooden').map((h) => h.id)).toEqual(['Ideas/Car'])
  })

  it('search: title first, accents folded, every word needed', () => {
    vault({ 'Food/Café notes': 'espresso\n', 'Food/Other': 'cafe cafe espresso\n', 'Food/Tea': 'cafe\n' })
    expect(searchNotes('cafe espresso').map((h) => h.id)).toEqual(['Food/Café notes', 'Food/Other'])
    expect(searchNotes('espresso')[0].snippet).toContain('<mark>')
  })

  it('to-dos follow an edited note, and the others are kept', () => {
    vault({ 'A': '- [ ] one\n', 'B': '- [ ] two\n' })
    expect(allTodos().map((t) => t.text).sort()).toEqual(['one', 'two'])
    fs.writeFileSync(fileOf('B'), '- [x] two\n- [ ] three\n')
    refresh({ force: true })
    expect(allTodos().filter((t) => !t.done).map((t) => t.text).sort()).toEqual(['one', 'three'])
  })
})
