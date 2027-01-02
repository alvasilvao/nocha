// Names, files and notes that aren't the usual: emoji folders, long names, Windows line breaks, other encodings, and a thing sent twice.
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { sendKeys } from '#/lib/change-key'
import { articleMarkdown } from '#/server/article.server'
import { db } from '#/server/db.server'
import { syncFeeds } from '#/server/feeds.server'
import { NOTES_DIR, createNote, fileOf, readNoteFile, refresh, renameFolder, renameNote, resolve, trashFolder, trashNote } from '#/server/notes.server'
import { addAlias } from '#/server/page-aliases.server'
import { setStar, stars } from '#/server/stars.server'
import { removeTodo, restoreTodo, setTodoDone } from '#/server/todos.server'
import { restoreTrashed } from '#/server/trash.server'
import { read, vault } from './helpers'

it('a to-do of a note with Windows line breaks comes back, and its next one ends its line alike', () => {
  vault({ A: 'x\r\n- [ ] milk\r\n- [ ] rent 🔁 every month 📅 2026-12-01\r\n' })
  removeTodo('A', 1, '- [ ] milk\r')
  restoreTodo('A', 1, '- [ ] milk\r')
  expect(read('A')).toBe('x\r\n- [ ] milk\r\n- [ ] rent 🔁 every month 📅 2026-12-01\r\n')
  setTodoDone('A', 2, '- [ ] rent 🔁 every month 📅 2026-12-01\r', true)
  expect(read('A')!.split('\n')[2]).toMatch(/^- \[ \] rent .*\r$/)
})

it('an emoji folder deleted takes the stars of what’s in it, and they come back', () => {
  vault({ '🚲 Rides/Plan': 'x' })
  setStar({ kind: 'note', ref: '🚲 Rides/Plan' }, true)
  const name = trashFolder('🚲 Rides')!
  expect(stars().some((s) => s.ref.startsWith('🚲'))).toBe(false)
  restoreTrashed(name)
  expect(stars().some((s) => s.ref === '🚲 Rides/Plan')).toBe(true)
  setStar({ kind: 'note', ref: '🚲 Rides/Plan' }, false)
})

it('a note with a very long name is saved, deleted and brought back', () => {
  vault({ x: 'x' })
  const id = `A folder with a name/${'é'.repeat(125)}`
  createNote(id, 'one')
  const name = trashNote(id)!
  expect(restoreTrashed(name).to).toBe(id)
  expect(readNoteFile(id)).toBe('one')
})

it('a file keeps who may read it', () => {
  vault({ A: '[[B]]', B: 'x' })
  fs.chmodSync(fileOf('A'), 0o600)
  renameNote('B', 'C')
  expect(read('A')).toBe('[[C]]')
  expect(fs.statSync(fileOf('A')).mode & 0o777).toBe(0o600)
})

it('a note that isn’t UTF-8 is left as it is when a link in it moves', () => {
  vault({ A: 'x', B: 'x' })
  const latin = Buffer.from('caf\xe9 [[B]]', 'latin1')
  fs.writeFileSync(fileOf('A'), latin)
  refresh({ force: true })
  renameNote('B', 'C')
  expect(fs.readFileSync(fileOf('A'))).toEqual(latin)
})

it('finds a note by its name however its accents are written', () => {
  vault({ ['Cafe\u0301']: 'x' })
  expect(resolve('Caf\u00e9')?.title.normalize()).toBe('Caf\u00e9')
})

it.skipIf(fs.existsSync(NOTES_DIR.toUpperCase()))('a folder renamed leaves links to another that differs only in case', () => {
  vault({ 'Work/A': 'x', 'work/B': 'x', C: '[[Work/A]] [[work/B]]' })
  renameFolder('Work', 'Job')
  expect(read('C')).toBe('[[Job/A]] [[work/B]]')
  expect(read('work/B')).toBe('x')
})

it('posts with the same words keep each its own thread when their folder is renamed outside Nocha', () => {
  vault({ 'Same/.keep': '', 'Same/one': 'hello', 'Same/two': 'hello' })
  fs.writeFileSync(path.join(NOTES_DIR, 'Same', '.channel'), 'channel: same-words\n')
  refresh({ force: true })
  syncFeeds()
  const posts = () => db.prepare("SELECT note_id, id FROM messages WHERE channel_id = (SELECT id FROM channels WHERE folder LIKE '%ame') AND note_id LIKE '%ame/%' ORDER BY note_id").all() as { note_id: string; id: number }[]
  const was = posts()
  expect(was.length).toBeGreaterThanOrEqual(2)
  fs.rmSync(path.join(NOTES_DIR, 'Same', '.channel'))
  fs.renameSync(path.join(NOTES_DIR, 'Same'), path.join(NOTES_DIR, 'Tame'))
  fs.writeFileSync(path.join(NOTES_DIR, 'Tame', '.channel'), '')
  refresh({ force: true })
  syncFeeds()
  const ids = Object.fromEntries(db.prepare("SELECT note_id, id FROM messages WHERE note_id IN ('Tame/one', 'Tame/two')").raw().all() as [string, number][])
  expect(ids).toEqual(Object.fromEntries(was.filter((p) => /one|two/.test(p.note_id)).map((p) => [p.note_id.replace('Same', 'Tame'), p.id])))
})

it('an alias is added as YAML reads it, or not at all', () => {
  const of = (line: string) => addAlias(`---\n${line}\n---\nT`, 'Kat').split('\n---\n')[0].slice(4)
  expect(of('aliases: [Kate] # her names')).toBe('aliases: [Kate, Kat]')
  expect(of('aliases:\n- Kate\ntags: x')).toBe('aliases:\n- Kate\n- Kat\ntags: x')
  expect(of('aliases: [\n  Kate\n]')).toBe('aliases: [\n  Kate\n]')
  expect(addAlias('T', '1984')).toBe('---\naliases: ["1984"]\n---\nT')
})

it('inline code of a saved page that a plugin would run is words', async () => {
  const filler = 'An ordinary sentence of the article, long enough to count as text. '.repeat(12)
  const md = (await articleMarkdown(`<html><body><article><h1>H</h1><p>${filler}</p><p>Run <code>npm test</code> or <code>= this.file</code> or <code>&lt;% x %&gt;</code></p></article></body></html>`, 'https://example.com'))!
  expect(md).toContain('`npm test`')
  expect(md).not.toMatch(/`\s*=|`<%|(?<!\\)<%/)
})

it('the same words sent again have the same key, until they’re sent', () => {
  const keys = sendKeys()
  const first = keys.of('hi')
  expect(keys.of('hi')).toBe(first)
  expect(keys.of('hi!')).not.toBe(first)
  const second = keys.of('hi')
  keys.sent()
  expect(keys.of('hi')).not.toBe(second)
})
