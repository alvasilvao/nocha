// Finding a note: search's order (server/notes-find.server.ts), and a folder's page (server/note-view.server.ts folderView).
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { findFiles, folderView, noteLines, tagView } from '#/server/note-view.server'
import { NOTES_DIR, refresh, searchNotes } from '#/server/notes.server'
import { noteOpened } from '#/server/recent-notes.server'
import { vault } from './helpers'

beforeEach(() => void db.exec('DELETE FROM note_opened'))

describe('search’s order', () => {
  const ids = (q: string) => searchNotes(q).map((h) => h.id)
  beforeEach(() =>
    vault({
      'Notes on a boat': 'x',
      'Boat costs': 'boat boat boat boat boat boat',
      'Projects/Boat': 'the plan',
      'Boat trips': 'x',
      Garden: 'a boat boat boat in the pond',
    }),
  )

  it('is the note with that name, names that start with it, names with it, then texts', () => {
    expect(ids('boat')).toEqual(['Projects/Boat', 'Boat costs', 'Boat trips', 'Notes on a boat', 'Garden'])
  })

  it('has the ones I opened first, among names that fit as well', () => {
    noteOpened('Boat trips')
    noteOpened('Garden')
    expect(ids('boat')).toEqual(['Projects/Boat', 'Boat trips', 'Boat costs', 'Notes on a boat', 'Garden'])
  })

  it('has names with a word that starts with it before names with it inside one, opened or not', () => {
    vault({ 'Thread notes': 're re re', 'Boat review': 'x', Redpine: 'x' })
    noteOpened('Thread notes')
    expect(ids('re')).toEqual(['Redpine', 'Boat review', 'Thread notes'])
  })
})

describe('a folder’s page', () => {
  beforeEach(() =>
    vault({
      'Projects/My Boat/Plan B': 'Second',
      'Projects/My Boat/Plan 10': 'x',
      'Projects/My Boat/Plan 9': '# Plan 9\n\nFirst line',
      'Projects/My Boat/Costs/2026': 'x',
      'Projects/My Boat/Costs/Old/2025': 'x',
      'Projects/My Boats/Other': 'x',
      Top: 'x',
    }),
  )

  it('has its folders, with all the notes inside, and its own notes, last changed first', () => {
    fs.mkdirSync(path.join(NOTES_DIR, 'Projects/My Boat/Empty'))
    refresh({ force: true })
    const v = folderView('projects/my-boat', 'changed')!
    expect(v).toMatchObject({ path: 'Projects/My Boat', name: 'My Boat', total: 3 })
    expect(v.folders).toEqual([
      { path: 'Projects/My Boat/Costs', count: 2, channel: false },
      { path: 'Projects/My Boat/Empty', count: 0, channel: false },
    ])
    expect(v.notes.map((n) => n.title)).toEqual(['Plan 9', 'Plan 10', 'Plan B'])
    expect(v.notes[0].excerpt).toContain('First line')
  })

  it('sorts by name, numbers as numbers', () => {
    expect(folderView('projects/my-boat', 'name')!.notes.map((n) => n.title)).toEqual(['Plan 9', 'Plan 10', 'Plan B'])
  })

  it('has the top of the notes at no path, and nothing at one that isn’t there', () => {
    const top = folderView('', 'changed')!
    expect(top.name).toBe('Notes')
    expect(top.folders).toEqual([{ path: 'Projects', count: 6, channel: false }])
    expect(top.notes.map((n) => n.id)).toEqual(['Top'])
    expect(folderView('projects/car', 'changed')).toBeNull()
  })

  it('says which channel it is, and where its posts open', () => {
    postMessage({ channel: 'fp-cycling', body: '# Races\n\nToday.', note: '2026-12-18' })
    const { folder } = db.prepare("SELECT folder FROM channels WHERE id = 'fp-cycling'").get() as { folder: string }
    const v = folderView(folder, 'changed')!
    expect(v.channel).toBe('fp-cycling')
    expect(v.notes[0].post).toMatchObject({ channel: 'fp-cycling', thread: false })
  })
})

it('a tag’s page has the 300 notes changed last, and says how many there are', () => {
  vault(Object.fromEntries(Array.from({ length: 302 }, (_, i) => [`Ideas/${i}`, `Number ${i} #many`])))
  for (let i = 0; i < 302; i++) fs.utimesSync(path.join(NOTES_DIR, `Ideas/${i}.md`), 1_700_000_000 + i, 1_700_000_000 + i)
  refresh({ force: true })
  const v = tagView('many')!
  expect(v.total).toBe(302)
  expect(v.notes).toHaveLength(300)
  expect(v.notes[0]).toMatchObject({ id: 'Ideas/301', lines: ['Number 301 #many'] })
})

it('a tag’s page is by name when asked, with a note’s first three lines that carry it; Starred’s rows say the same as a folder’s', () => {
  vault({ 'Zebra': 'One #x\nTwo #x\nThree #x\nFour #x', 'Apple': 'Red #x' })
  expect(tagView('x', 'name')!.notes.map((n) => [n.title, n.lines])).toEqual([['Apple', ['Red #x']], ['Zebra', ['One #x', 'Two #x', 'Three #x']]])
  const [apple] = folderView('', 'name')!.notes
  expect(noteLines(['Apple', 'Gone'])).toEqual({ Apple: { when: apple.when, excerpt: apple.excerpt } })
})

it('a folder’s page has its files that aren’t notes, counts those further in, and finds them by name', () => {
  vault({ 'Trip/Plan': 'x', 'Trip/Papers/Read me': 'x' })
  const put = (rel: string, text: string) => fs.writeFileSync(path.join(NOTES_DIR, rel), text)
  put('Trip/Map of Rome.png', 'png')
  put('Trip/Papers/Ticket #1.pdf', 'ticket')
  put('Trip/.hidden.pdf', 'no')
  refresh({ force: true })
  const v = folderView('trip', 'name')!
  expect(v.files).toMatchObject([{ path: 'Trip/Map of Rome.png', name: 'Map of Rome.png', folder: 'Trip', size: 3, url: '/api/file/Trip/Map%20of%20Rome.png' }])
  expect(v).toMatchObject({ total: 1, totalFiles: 1 })
  expect(v.folders).toEqual([{ path: 'Trip/Papers', count: 1, files: 1, channel: false }])
  expect(findFiles('', 'TICKET').map((f) => f.url)).toEqual(['/api/file/Trip/Papers/Ticket%20%231.pdf'])
  expect(findFiles('Trip/Papers', 'map')).toEqual([])
  expect(findFiles('', ' ')).toEqual([])
})
