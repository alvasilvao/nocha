// Notes that can't be read, or that go missing outside Nocha and come back: their posts and threads stay.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '#/server/db.server'
import { setChannel } from '#/server/channel-folders.server'
import { syncFeeds } from '#/server/feeds.server'
import { index, state } from '#/server/notes-index.server'
import { NOTES_DIR, refresh, trashNote } from '#/server/notes.server'
import { restoreTrashed } from '#/server/trash.server'
import { read, vault } from './helpers'

const at = (rel: string) => path.join(NOTES_DIR, ...rel.split('/'))
const away = path.join(path.dirname(NOTES_DIR), `away-${process.pid}`)
type Post = { id: number; channel_id: string; hidden_at: number | null }
const post = (note: string) => db.prepare('SELECT id, channel_id, hidden_at FROM messages WHERE note_id = ?').get(note) as Post | undefined
const channel = (folder: string) => db.prepare('SELECT id FROM channels WHERE folder = ?').pluck().get(folder) as string | undefined
const gone = (id: string) => !!db.prepare('SELECT 1 FROM gone_channels WHERE channel_id = ?').get(id)
const reply = (p: Post) =>
  db.prepare("INSERT INTO messages (channel_id, thread_id, author, author_name, body, created_at) VALUES (?, ?, 'me', 'Me', 'A reply', 1)").run(p.channel_id, p.id)
const replies = (id: number) => db.prepare('SELECT COUNT(*) FROM messages WHERE thread_id = ?').pluck().get(id)
const sync = () => {
  refresh({ force: true })
  syncFeeds()
}
/** As when Nocha starts: nothing indexed yet. */
const restart = () => {
  index.clear()
  const g = globalThis as Record<string, unknown>
  for (const k of ['__noteFolders', '__channelMarks', '__notesUnread', '__searchHashes', '__noteState', '__feedsSyncedAt', '__postHash']) delete g[k]
  state.dirty = true
}
/** A tagged folder with two posts, the first with a reply. */
function trips() {
  vault({ 'Trips/One': 'First trip', 'Trips/Two': 'Second trip' })
  setChannel('Trips', true)
  const p = post('Trips/One')!
  reply(p)
  return p
}

// The tests share a database, and a post that comes back brings its replies.
beforeEach(() => {
  vault({})
  db.exec("DELETE FROM messages WHERE thread_id IS NOT NULL; DELETE FROM messages; DELETE FROM channels WHERE id LIKE 'folder:%' AND id NOT IN (SELECT channel_id FROM reads)")
  restart()
  syncFeeds()
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const p of ['Trips', 'Trips/One.md']) if (fs.existsSync(at(p))) fs.chmodSync(at(p), 0o755)
  fs.rmSync(away, { recursive: true, force: true })
})

// Root reads everything.
describe.skipIf(process.getuid?.() === 0)('what can’t be read', () => {
  it('a note, at a start: the others are indexed, and its post stays', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = trips()
    fs.chmodSync(at('Trips/One.md'), 0)
    restart()
    syncFeeds()
    expect(index.has('Trips/Two')).toBe(true)
    expect(post('Trips/One')).toEqual(p)

    fs.chmodSync(at('Trips/One.md'), 0o644)
    sync()
    expect(index.has('Trips/One')).toBe(true)
    expect(post('Trips/One')).toEqual(p)
    expect(replies(p.id)).toBe(1)
  })

  it('a note that turns out to be gone: its post goes too', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    trips()
    fs.chmodSync(at('Trips/One.md'), 0)
    restart()
    syncFeeds()
    fs.rmSync(at('Trips/One.md'))
    sync()
    expect(post('Trips/One')).toBeUndefined()
  })

  it('a folder that can’t be read doesn’t stop the watching of the rest', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    trips()
    fs.chmodSync(at('Trips'), 0)
    sync()
    const walks = vi.spyOn(fs, 'readdirSync')
    refresh()
    expect(walks).not.toHaveBeenCalled()
    walks.mockRestore()
  })

  it.each([false, true])('a folder (at a start: %s): its notes, posts and channel stay', (atStart) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const p = trips()
    fs.chmodSync(at('Trips'), 0)
    if (atStart) restart()
    sync()
    expect(index.has('Trips/One')).toBe(!atStart)
    expect(post('Trips/One')).toEqual(p)
    expect(gone(p.channel_id)).toBe(false)

    fs.chmodSync(at('Trips'), 0o755)
    sync()
    expect(index.has('Trips/One')).toBe(true)
    expect(post('Trips/One')).toEqual(p)
    expect(channel('Trips')).toBe(p.channel_id)
  })
})

describe('what goes missing and comes back', () => {
  it('a channel folder: its channel, posts, threads and hidden posts are as before', () => {
    const p = trips()
    db.prepare('UPDATE messages SET hidden_at = 5 WHERE note_id = ?').run('Trips/Two')
    const two = post('Trips/Two')
    fs.renameSync(at('Trips'), away)
    sync()
    expect(post('Trips/One')).toBeUndefined()
    expect(gone(p.channel_id)).toBe(true)

    fs.renameSync(away, at('Trips'))
    sync()
    expect(post('Trips/One')).toEqual(p)
    expect(post('Trips/Two')).toEqual(two)
    expect(replies(p.id)).toBe(1)
    expect(channel('Trips')).toBe(p.channel_id)
    expect(gone(p.channel_id)).toBe(false)
  })

  it('a note edited meanwhile: its post, with the new text', () => {
    const p = trips()
    fs.rmSync(at('Trips/One.md'))
    sync()
    fs.writeFileSync(at('Trips/One.md'), 'First trip, longer')
    sync()
    expect(post('Trips/One')).toEqual(p)
    expect(db.prepare('SELECT body FROM messages WHERE id = ?').pluck().get(p.id)).toBe('First trip, longer')
  })

  it('a channel folder that stays away: deleted after 30 days, unless it has replies', () => {
    const p = trips()
    fs.renameSync(at('Trips'), away)
    sync()
    db.prepare('UPDATE gone_channels SET gone_at = ?').run(Date.now() - 29 * 86_400_000)
    syncFeeds({ force: true })
    expect(channel('Trips')).toBe(p.channel_id)
    db.prepare('UPDATE gone_channels SET gone_at = ?').run(Date.now() - 31 * 86_400_000)
    syncFeeds({ force: true })
    expect(channel('Trips')).toBe(p.channel_id)
    expect(replies(p.id)).toBe(1)
    db.prepare('DELETE FROM messages WHERE thread_id = ?').run(p.id)
    syncFeeds({ force: true })
    expect(channel('Trips')).toBeUndefined()
  })

  it('a note deleted in Nocha: a new one by its name is a new post, and the trash still has the old', () => {
    const p = trips()
    const key = trashNote('Trips/One')!
    sync()
    fs.writeFileSync(at('Trips/One.md'), 'Another')
    sync()
    expect(post('Trips/One')!.id).not.toBe(p.id)
    fs.rmSync(at('Trips/One.md'))
    sync()
    restoreTrashed(key)
    sync()
    expect(read('Trips/One')).toBe('First trip')
    expect(post('Trips/One')).toEqual(p)
  })
})
