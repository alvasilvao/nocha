// Folders tagged as channels: tagging, untagging, moving a tagged folder, nesting,
// and where a job's channel puts its notes.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { renameJobFolder, setChannel } from '#/server/channel-folders.server'
import { syncFeeds } from '#/server/feeds.server'
import { postMessage, showChannelAs } from '#/server/messages.server'
import { CHANNEL_MARK, NOTES_DIR, channelMarks, refresh, renameFolder } from '#/server/notes.server'
import { postNoteOfThreadNote } from '#/server/thread-notes.server'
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
  it('renames a job’s folder safely when the name is taken, odd or only changes case', () => {
    const job = (id: string, label: string) =>
      postMessage({ channel: id, channelInfo: { name: id, icon: '📰', label }, author: id, body: 'Hi', note: '2026-01-01' })
    const folderOf = (id: string) => db.prepare('SELECT folder FROM channels WHERE id = ?').pluck().get(id) as string
    const rename = (id: string, label: string) => {
      renameJobFolder(id, label)
      showChannelAs(id, { label })
    }
    vault({ 'Jobs/Mine/Plan': 'My own notes', 'Jobs/lower/Plan': 'Also mine' })
    job('r-one', 'One')
    job('r-two', 'Two')

    rename('r-one', 'Mine') // a folder of my own: untouched
    expect(folderOf('r-one')).toBe('Jobs/Mine 2')
    expect(read('Jobs/Mine/Plan')).toBe('My own notes')

    rename('r-two', 'Mine') // and another job's
    expect(folderOf('r-two')).toBe('Jobs/Mine 3')

    rename('r-two', 'Lower') // differs from a folder of mine only in case: one folder on a Mac
    expect(folderOf('r-two')).toBe('Jobs/Lower 2')

    rename('r-two', 'LOWER') // its own, only the case
    expect(folderOf('r-two')).toBe('Jobs/LOWER 2')

    rename('r-two', '../a/b') // never outside Jobs/
    expect(folderOf('r-two')).toMatch(/^Jobs\/[^/]+$/)
    expect(postsIn('r-two')).toHaveLength(1)

    // And it keeps posting into the one folder.
    rename('r-one', 'Solo')
    rename('r-one', 'SOLO')
    postMessage({ channel: 'r-one', author: 'r-one', body: 'Again', note: '2026-01-02' })
    expect(folderOf('r-one')).toBe('Jobs/SOLO')
    expect(postsIn('r-one')).toEqual(['Jobs/SOLO/2026-01-01', 'Jobs/SOLO/2026-01-02'])
    expect(fs.readdirSync(path.join(NOTES_DIR, 'Jobs')).filter((n) => n.toLowerCase() === 'solo')).toEqual(['SOLO'])
  })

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
