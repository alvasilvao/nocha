// Notes made outside Nocha with names Obsidian doesn't allow, and a daily folder that was a channel already.
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { syncFeeds } from '#/server/feeds.server'
import { NOTES_DIR, appendNote, bodyOf, channelMarks, createNote, fileOf, readNoteFile, refresh, renameFolder, renameNote, saveNote, trashNote } from '#/server/notes.server'
import { hashOf } from '#/server/hash.server'
import { rewriteTodo } from '#/server/todos.server'
import { read, vault } from './helpers'

it('opens, saves, moves and deletes a note with ? or : in its name', () => {
  vault({ 'Old/What now?': 'text', 'Old/9:30 call': 'see [[Old/What now?]]', Other: '[[Old/9:30 call]]' })
  expect(bodyOf({ id: 'Old/What now?' })).toBe('text')
  saveNote('Old/What now?', 'more', hashOf('text'))
  expect(read('Old/What now?')).toBe('more')
  renameFolder('Old', 'New')
  expect(read('Other')).toBe('[[New/9:30 call]]')
  expect(read('New/9:30 call')).toBe('see [[New/What now?]]')
  renameNote('New/What now?', 'What now?')
  renameNote('What now?', 'Plan')
  expect(read('Plan')).toBe('more')
  trashNote('New/9:30 call')
  expect(read('New/9:30 call')).toBeNull()
})

it('makes none, and never leaves the folder', () => {
  vault({ Plan: 'x' })
  for (const bad of ['a?', 'b:c', 'd|e', 'f#g']) {
    expect(() => createNote(bad, '')).toThrow(/Not a valid/)
    expect(() => appendNote(bad, 'x')).toThrow(/Not a valid/)
    expect(() => renameNote('Plan', bad)).toThrow(/Not a valid/)
  }
  for (const out of ['../x', 'a/../../x', '..', '.git/config', 'a/.hidden', 'a\\..\\b', 'a\0b', '/etc/passwd', 'a//b', '']) expect(() => fileOf(out)).toThrow()
  expect(readNoteFile('Plan')).toBe('x')
})

it('a to-do changed in its editor keeps its block id', () => {
  vault({ Plan: '- [ ] call Ana ^ab12\n- [ ] other' })
  rewriteTodo('Plan', 0, '- [ ] call Ana ^ab12', () => 'call Bea 📅 2027-01-02')
  expect(read('Plan')).toBe('- [ ] call Bea 📅 2027-01-02 ^ab12\n- [ ] other')
})

it('the daily folder is the Journal, whatever its tag says: posts of the channel it was go there', () => {
  vault({ 'Daily/2026-12-01': 'a day' })
  fs.writeFileSync(path.join(NOTES_DIR, 'Daily', '.channel'), 'channel: folder:Mine\n')
  // As db.server.ts leaves it: the other channel without its folder.
  db.exec("DELETE FROM messages; INSERT INTO channels (id, name, icon, label, folder, created_at) VALUES ('folder:Mine', 'mine', '📁', 'Mine', NULL, 1)")
  const { lastInsertRowid } = db.prepare("INSERT INTO messages (channel_id, author, author_name, body, created_at, note_id) VALUES ('folder:Mine', 'me', 'Me', 'a day', 1, 'Daily/2026-12-01')").run()
  refresh({ force: true })
  syncFeeds({ force: true })
  expect(channelMarks().get('Daily')).toBe('daily')
  expect(db.prepare('SELECT id, channel_id FROM messages').all()).toEqual([{ id: Number(lastInsertRowid), channel_id: 'daily' }])
})
