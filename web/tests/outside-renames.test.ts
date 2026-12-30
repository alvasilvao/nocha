// Notes renamed outside Nocha (Obsidian): their star, reminder, thread and unsaved text follow them.
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, expect, it } from 'vitest'
import { setChannel } from '#/server/channel-folders.server'
import { db } from '#/server/db.server'
import { syncFeeds } from '#/server/feeds.server'
import { remakeNote, saveBody } from '#/server/note-actions.server'
import { nameNow } from '#/server/note-moves.server'
import { NOTES_DIR, hashOf, refresh, trashNote } from '#/server/notes.server'
import { setStar, stars } from '#/server/stars.server'
import { appendToThreadNote } from '#/server/thread-notes.server'
import { read, vault } from './helpers'

const at = (p: string) => path.join(NOTES_DIR, ...p.split('/'))
const mv = (a: string, b: string) => {
  fs.mkdirSync(path.dirname(at(b)), { recursive: true })
  fs.renameSync(at(a), at(b))
}
const starred = () => stars().map((s) => `${s.kind} ${s.ref}`)
const save = (id: string, base: string, body: string) => saveBody({ id, body, baseHash: hashOf(base), baseBody: base, key: undefined })

beforeEach(() => {
  db.exec('DELETE FROM messages WHERE thread_id IS NOT NULL; DELETE FROM messages; DELETE FROM stars; DELETE FROM note_reminders; DELETE FROM note_moves')
  vault({ 'Ideas/Plan': 'the plan', 'Ideas/Deep/One': 'one', 'Ideas/Deep/Two': 'two', E1: '', E2: '', 'Rides/Lake': 'To the lake' })
})

it('a note: its star, reminder and old name', () => {
  setStar({ kind: 'note', ref: 'Ideas/Plan' }, true)
  db.prepare("INSERT INTO note_reminders (note_id, due_at) VALUES ('Ideas/Plan', 5)").run()
  mv('Ideas/Plan.md', 'Work/Big plan.md')
  refresh({ force: true })
  expect(starred()).toEqual(['note Work/Big plan'])
  expect(db.prepare('SELECT note_id FROM note_reminders').pluck().all()).toEqual(['Work/Big plan'])
  expect(nameNow('Ideas/Plan')).toBe('Work/Big plan')
})

it('a folder: its star, and those inside', () => {
  for (const s of [{ kind: 'folder', ref: 'Ideas' }, { kind: 'folder', ref: 'Ideas/Deep' }, { kind: 'note', ref: 'Ideas/Deep/One' }] as const) setStar(s, true)
  mv('Ideas', 'Thoughts')
  refresh({ force: true })
  expect(starred()).toEqual(['folder Thoughts', 'folder Thoughts/Deep', 'note Thoughts/Deep/One'])
})

it('notes moved out of a folder that stays: its star stays', () => {
  setStar({ kind: 'folder', ref: 'Ideas' }, true)
  mv('Ideas/Plan.md', 'Work/Plan.md')
  refresh({ force: true })
  expect(starred()).toEqual(['folder Ideas'])
})

it('several gone with the same text: none is guessed, but by its name', () => {
  setStar({ kind: 'note', ref: 'E1' }, true)
  mv('E1.md', 'X.md')
  mv('E2.md', 'Y.md')
  refresh({ force: true })
  expect(starred()).toEqual(['note E1'])
  vault({ E1: '', E2: '' })
  mv('E1.md', 'In/E1.md')
  mv('E2.md', 'In/E2.md')
  refresh({ force: true })
  expect(starred()).toEqual(['note In/E1'])
})

it('a post: the next reply goes in the same thread note', () => {
  setChannel('Rides', true)
  syncFeeds({ force: true })
  const post = db.prepare("SELECT id, channel_id FROM messages WHERE note_id = 'Rides/Lake'").get() as { id: number; channel_id: string }
  const reply = (body: string) =>
    appendToThreadNote(
      Number(db.prepare("INSERT INTO messages (channel_id, thread_id, author, author_name, body, created_at) VALUES (?, ?, 'me', 'Me', ?, 1)").run(post.channel_id, post.id, body).lastInsertRowid),
    )
  reply('First')
  mv('Rides/Lake.md', 'Rides/Big lake.md')
  refresh({ force: true })
  syncFeeds()
  reply('Second')
  expect(read('Rides/Threads/Big lake')).toMatch(/First[^]*Second/)
  expect(fs.existsSync(at('Rides/Threads/Lake.md'))).toBe(false)
})

it('typed under the old name: saved in the renamed note, also before Nocha saw the rename', () => {
  mv('Ideas/Plan.md', 'Ideas/Better.md')
  expect(save('Ideas/Plan', 'the plan', 'the plan, typed')).toMatchObject({ ok: true, id: 'Ideas/Better' })
  expect(read('Ideas/Better')).toBe('the plan, typed')
})

it('typed in a deleted note: said to be gone, and it can be put back', () => {
  trashNote('Ideas/Plan')
  expect(save('Ideas/Plan', 'the plan', 'typed')).toMatchObject({ ok: false, gone: true, current: null })
  expect(remakeNote('Ideas/Plan', 'typed')).toBe('Ideas/Plan')
  expect(read('Ideas/Plan')).toBe('typed')
  expect(() => remakeNote('Ideas/Plan', 'again')).toThrow('already')
  expect(read('Ideas/Plan')).toBe('typed')
})
