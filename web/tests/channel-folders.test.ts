// Folders tagged as channels: tagging, untagging, moving a tagged folder, nesting,
// and where a job's channel puts its notes.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { renameJobFolder, setChannel, syncFeeds } from '#/server/feeds.server'
import { postMessage } from '#/server/messages.server'
import { CHANNEL_MARK, NOTES_DIR, channelMarks, refresh, renameFolder } from '#/server/notes.server'
import { postNoteOfThreadNote } from '#/server/threads.server'
import { read, vault } from './helpers'

const channelOfFolder = (folder: string) =>
  db.prepare('SELECT id, name FROM channels WHERE folder = ?').get(folder) as { id: string; name: string } | undefined
const postsIn = (channelId: string) =>
  db
    .prepare('SELECT note_id FROM messages WHERE channel_id = ? AND hidden_at IS NULL ORDER BY note_id')
    .pluck()
    .all(channelId) as string[]
const tag = (folder: string) => fs.readFileSync(path.join(NOTES_DIR, ...folder.split('/'), CHANNEL_MARK), 'utf8')

describe('a folder shown as a channel', () => {
  it('moves a renamed job’s folder, its posts, notes and links with it, unless I named the folder', () => {
    vault({ 'Jobs/Berlin/Notes/Trams': 'Kept', Elsewhere: 'See [[Jobs/Berlin/Notes/Trams]]' })
    const post = (label: string, note: string) =>
      postMessage({ channel: 'mover', channelInfo: { name: 'mover', icon: '📰', label }, author: 'mover', body: note, note })
    fs.writeFileSync(path.join(NOTES_DIR, 'Jobs', 'Berlin', CHANNEL_MARK), 'channel: mover\n')
    post('Berlin', '2026-01-01')

    renameJobFolder('mover', 'Munich')
    expect(channelOfFolder('Jobs/Munich')?.id).toBe('mover')
    expect(postsIn('mover')).toEqual(['Jobs/Munich/2026-01-01'])
    expect(read('Jobs/Munich/Notes/Trams')).toBe('Kept')
    expect(read('Elsewhere')).toContain('[[Jobs/Munich/Notes/Trams]]')

    renameFolder('Jobs/Munich', 'Jobs/Mine')
    syncFeeds()
    post('Munich', '2026-01-02')
    renameJobFolder('mover', 'Hamburg')
    expect(channelOfFolder('Jobs/Mine')?.id).toBe('mover')
  })

  // lib/jobs.py makes it before a job's first run, for the notes the job keeps in Notes/.
  it('takes a job’s first post into the folder its run already tagged, synced or not', () => {
    for (const [id, label, synced] of [['early-a', 'Early A', false], ['early-b', 'Early B', true]] as const) {
      vault({ [`Jobs/${label}/Notes/Idea`]: 'Kept' })
      fs.writeFileSync(path.join(NOTES_DIR, 'Jobs', label, CHANNEL_MARK), `channel: ${id}\n`)
      if (synced) syncFeeds()
      postMessage({ channel: id, channelInfo: { name: id, icon: '📰', label }, author: id, body: 'First', note: '2026-01-01' })
      expect(channelOfFolder(`Jobs/${label}`)?.id).toBe(id)
      expect(postsIn(id)).toEqual([`Jobs/${label}/2026-01-01`])
    }
  })

  it('is a plain folder until tagged, then a channel with its notes as posts', () => {
    vault({ 'Rides/2026-12-12': 'Ride one', 'Rides/2026-12-13': 'Ride two' })
    syncFeeds()
    expect(channelOfFolder('Rides')).toBeUndefined()

    expect(setChannel('Rides', true)).toBe('rides')
    const ch = channelOfFolder('Rides')!
    expect(tag('Rides')).toContain(`channel: ${ch.id}`)
    expect(postsIn(ch.id)).toEqual(['Rides/2026-12-12', 'Rides/2026-12-13'])
  })

  it('keeps its channel, posts and read state when moved or renamed', () => {
    vault({ 'Trips/2026-12-01': 'Paris' })
    setChannel('Trips', true)
    const ch = channelOfFolder('Trips')!
    const post = db.prepare('SELECT id FROM messages WHERE note_id = ?').pluck().get('Trips/2026-12-01')

    renameFolder('Trips', 'Travel/Trips')
    syncFeeds()
    expect(channelOfFolder('Travel/Trips')?.id).toBe(ch.id)
    expect(db.prepare('SELECT id FROM messages WHERE note_id = ?').pluck().get('Travel/Trips/2026-12-01')).toBe(post)
  })

  it('stops being a channel when untagged: the notes stay, the channel goes', () => {
    vault({ 'Log/2026-12-01': 'Entry' })
    setChannel('Log', true)
    const ch = channelOfFolder('Log')!
    setChannel('Log', false)
    expect(fs.existsSync(path.join(NOTES_DIR, 'Log', '2026-12-01.md'))).toBe(true)
    expect(db.prepare('SELECT 1 FROM channels WHERE id = ?').get(ch.id)).toBeUndefined()
  })

  it('can’t be inside another, nor hold one', () => {
    vault({ 'Outer/Inner/2026-12-01': 'x', 'Other/2026-12-01': 'y' })
    setChannel('Outer', true)
    expect(() => setChannel('Outer/Inner', true)).toThrow(/inside Outer/)
    setChannel('Other', true)
    // A tag written by hand inside a channel doesn't count: only the outermost does.
    fs.writeFileSync(path.join(NOTES_DIR, 'Outer', 'Inner', CHANNEL_MARK), 'channel: sneaky\n')
    refresh({ force: true })
    expect(channelMarks().has('Outer/Inner')).toBe(false)
  })

  it('has its threads in Threads/ inside it', () => {
    vault({ 'Rides/2026-12-12': 'Ride' })
    setChannel('Rides', true)
    expect(postNoteOfThreadNote('Rides/Threads/2026-12-12')).toBe('Rides/2026-12-12')
    expect(postNoteOfThreadNote('Elsewhere/Threads/2026-12-12')).toBeNull()
  })
})

describe('a job’s channel', () => {
  it('gets a tagged folder in Jobs/, and can’t be untagged', () => {
    vault({})
    postMessage({ channel: 'tl-job', channelInfo: { label: 'Weather' }, body: 'Sunny', note: '2026-12-14' })
    expect(channelOfFolder('Jobs/Weather')?.id).toBe('tl-job')
    expect(tag('Jobs/Weather')).toContain('channel: tl-job')
    expect(() => setChannel('Jobs/Weather', false)).toThrow(/job/)
  })
})
