// A post whose note is renamed or moved in Nocha stays the same post, with its thread.
import { beforeEach, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { setChannel } from '#/server/channel-folders.server'
import { syncFeeds } from '#/server/feeds.server'
import { renameNote } from '#/server/notes.server'
import { read, vault } from './helpers'

type Post = { id: number; channel_id: string; hidden_at: number | null }
const post = (note: string) => db.prepare('SELECT id, channel_id, hidden_at FROM messages WHERE note_id = ?').get(note) as Post | undefined
const replyChannels = (id: number) => db.prepare('SELECT channel_id FROM messages WHERE thread_id = ?').pluck().all(id)
const channel = (folder: string) => db.prepare('SELECT id FROM channels WHERE folder = ?').pluck().get(folder)
const rename = (from: string, to: string) => {
  renameNote(from, to)
  syncFeeds()
}

let p: Post
beforeEach(() => {
  db.exec('DELETE FROM messages WHERE thread_id IS NOT NULL; DELETE FROM messages')
  vault({ 'Rides/Lake': 'To the lake, see [[Lake#Map]]', 'Trips/Rome': 'Rome', 'Plain/Note': 'x' })
  setChannel('Rides', true)
  setChannel('Trips', true)
  syncFeeds({ force: true })
  p = post('Rides/Lake')!
  db.prepare("INSERT INTO messages (channel_id, thread_id, author, author_name, body, created_at) VALUES (?, ?, 'me', 'Me', 'A reply', 1)").run(p.channel_id, p.id)
})

it('renamed: also when it links to itself', () => {
  rename('Rides/Lake', 'Rides/Big lake')
  expect(read('Rides/Big lake')).toContain('[[Big lake#Map]]')
  expect(post('Rides/Big lake')).toEqual(p)
  expect(replyChannels(p.id)).toEqual([p.channel_id])
  expect(db.prepare('SELECT body FROM messages WHERE id = ?').pluck().get(p.id)).toContain('[[Big lake#Map]]')
})

it('moved to another channel: there, with its thread', () => {
  rename('Rides/Lake', 'Trips/Big lake')
  const trips = channel('Trips')
  expect(post('Trips/Big lake')).toEqual({ ...p, channel_id: trips })
  expect(replyChannels(p.id)).toEqual([trips])
})

it('moved out of its channel and back in, by any name: the same post', () => {
  rename('Rides/Lake', 'Plain/Lake')
  expect(post('Plain/Lake')).toBeUndefined()
  rename('Plain/Lake', 'Plain/Other')
  rename('Plain/Other', 'Rides/Back')
  expect(post('Rides/Back')).toEqual(p)
  expect(replyChannels(p.id)).toEqual([p.channel_id])
})

it('hidden: stays hidden', () => {
  db.prepare('UPDATE messages SET hidden_at = 5 WHERE id = ?').run(p.id)
  rename('Rides/Lake', 'Rides/Big lake')
  expect(post('Rides/Big lake')).toEqual({ ...p, hidden_at: 5 })
})
