// Recent (server/recent-notes.server.ts): the notes I opened last, and those someone else changed last.
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { bus } from '#/server/bus.server'
import { db, stmt } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { saveBody } from '#/server/note-actions.server'
import { asAuthor, closeSession, openSession } from '#/server/note-changes.server'
import { NOTES_DIR, hashOf, refresh, renameFolder, renameNote, trashNote } from '#/server/notes.server'
import { noteOpened, postOpened, recentNotes, recentPage } from '#/server/recent-notes.server'
import { vault } from './helpers'

const file = (id: string) => path.join(NOTES_DIR, ...id.split('/')) + '.md'
const write = (id: string, body: string) => {
  fs.mkdirSync(path.dirname(file(id)), { recursive: true })
  fs.writeFileSync(file(id), body)
  refresh({ force: true })
}
const asJob = (job: string, fn: () => void) => {
  const id = openSession(job, 'run', [NOTES_DIR])
  fn()
  closeSession(id)
}
const opened = async () => (await recentNotes()).opened
const updated = async () => (await recentNotes()).updated.map((u) => u.id)

beforeEach(() => {
  vault({ 'Ideas/Trip': 'Berlin\n', 'Ideas/Boat': 'Blue\n', 'People/Emma': 'Colleague\n' })
  db.exec('DELETE FROM note_opened; DELETE FROM note_changes; DELETE FROM writer_sessions')
})

describe('Opened', () => {
  it('has the last one opened first, each once, and not what isn’t there', async () => {
    for (const id of ['Ideas/Trip', 'People/Emma', 'Ideas/Trip', 'Nowhere']) noteOpened(id)
    expect(await opened()).toEqual(['Ideas/Trip', 'People/Emma'])
  })

  it('tells the pages only when the order changes', () => {
    noteOpened('Ideas/Trip')
    let told = 0
    const on = () => void told++
    bus.on('change', on)
    noteOpened('Ideas/Trip')
    expect(told).toBe(0)
    noteOpened('Ideas/Boat')
    expect(told).toBe(1)
    bus.off('change', on)
  })

  it('counts writing in a note, and opening a post', async () => {
    saveBody({ id: 'People/Emma', body: 'Colleague\nMoved\n', baseHash: hashOf('Colleague\n'), key: undefined })
    expect(await opened()).toEqual(['People/Emma'])
    postMessage({ channel: 'cycling', body: '# Races\n\nToday.', note: '2026-12-18' })
    const post = stmt('SELECT id, note_id FROM messages WHERE note_id IS NOT NULL ORDER BY id DESC LIMIT 1').get() as { id: number; note_id: string }
    postOpened(post.id)
    expect((await opened())[0]).toBe(post.note_id)
  })

  it('goes on past the short list’s twenty on the Recent page', async () => {
    vault(Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`Ideas/N${i}`, 'x'])))
    for (let i = 0; i < 25; i++) noteOpened(`Ideas/N${i}`)
    expect(await opened()).toHaveLength(20)
    const page = await recentPage('opened')
    expect(page).toHaveLength(25)
    expect(page[0].id).toBe('Ideas/N24')
  })

  it('has only a folder’s on its own page, those inside it too', async () => {
    vault({ 'Ideas/Trip': 'x', 'Ideas/Old/Raft': 'x', 'Ideas 2/Boat': 'x', 'People/Emma': 'x' })
    for (const id of ['Ideas/Trip', 'People/Emma', 'Ideas/Old/Raft', 'Ideas 2/Boat']) noteOpened(id)
    expect((await recentPage('opened', 'Ideas')).map((i) => i.id)).toEqual(['Ideas/Old/Raft', 'Ideas/Trip'])
  })

  it('keeps a folder’s after many opened elsewhere', async () => {
    vault({ 'People/Emma': 'x', ...Object.fromEntries(Array.from({ length: 210 }, (_, i) => [`Ideas/N${i}`, 'x'])) })
    noteOpened('People/Emma')
    for (let i = 0; i < 210; i++) noteOpened(`Ideas/N${i}`)
    expect(await recentPage('opened')).toHaveLength(200)
    expect((await recentPage('opened', 'People')).map((i) => i.id)).toEqual(['People/Emma'])
  })

  it('follows a note renamed, or in a folder renamed; a deleted one goes', async () => {
    noteOpened('Ideas/Trip')
    noteOpened('Ideas/Boat')
    renameNote('Ideas/Trip', 'Ideas/Long trip')
    renameFolder('Ideas', 'Plans')
    expect(await opened()).toEqual(['Plans/Boat', 'Plans/Long trip'])
    trashNote('Plans/Boat')
    expect(await opened()).toEqual(['Plans/Long trip'])
  })
})

describe('Updated', () => {
  // Names of its own: Nocha puts a change to a name it renamed in the last minute down to me.
  beforeEach(() => {
    vault({ 'Trips/Rail': 'Berlin\n', 'Trips/Boat': 'Blue\n', 'People/Olivia': 'Friend\n', 'People/Emma': 'Colleague\n' })
    db.exec('DELETE FROM note_changes')
  })

  it('has others’ changes, newest first, each note once, with who', async () => {
    asJob('scout', () => {
      write('Trips/Rail', 'Berlin\nHamburg\n')
      write('People/Olivia', 'Friend\nNew team\n')
      write('Trips/Rail', 'Berlin\nHamburg\nMunich\n')
    })
    const { updated } = await recentNotes()
    expect(updated.map((u) => [u.id, u.who])).toEqual([
      ['Trips/Rail', 'scout'],
      ['People/Olivia', 'scout'],
    ])
  })

  it('says on the Recent page who changed what, and when', async () => {
    asJob('scout', () => write('Trips/Rail', 'Berlin\nHamburg\n'))
    const [item, ...more] = await recentPage('updated')
    expect(more).toEqual([])
    expect(item).toMatchObject({ id: 'Trips/Rail', title: 'Rail', folder: 'Trips', who: 'scout' })
    expect(item.summary).toBeTruthy()
    expect(item.day).toMatch(/^\d{4}-\d\d-\d\d$/)
    expect(item.time).toMatch(/^\d\d:\d\d$/)
  })

  it('has only a folder’s on its own page', async () => {
    asJob('scout', () => {
      write('Trips/Rail', 'Berlin\nHamburg\n')
      write('People/Olivia', 'Friend\nNew team\n')
    })
    expect((await recentPage('updated', 'Trips')).map((i) => i.id)).toEqual(['Trips/Rail'])
  })

  it('leaves out mine, upkeep, moves and Archive/', async () => {
    saveBody({ id: 'People/Emma', body: 'Colleague\nMine\n', baseHash: hashOf('Colleague\n'), key: undefined })
    asAuthor('nocha', 'nocha', () => saveBody({ id: 'Trips/Boat', body: 'Red\n', baseHash: hashOf('Blue\n'), key: undefined }))
    asJob('scout', () => {
      fs.renameSync(file('Trips/Rail'), file('Trips/Journey'))
      refresh({ force: true })
      write('Archive/Old', 'kept\n')
    })
    refresh({ force: true })
    expect(await updated()).toEqual([])
  })
})
