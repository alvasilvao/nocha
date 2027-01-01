// The notes as I last saw them, in a database apart from nocha.db (server/db.server.ts openSeen).
import Database from 'better-sqlite3'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { MIGRATIONS, db as live, migrate, openSeen } from '#/server/db.server'

let dir: string
beforeEach(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seen-'))))
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))
const open = () => new Database(path.join(dir, 'nocha.db'))
const seenFile = () => path.join(dir, 'notes-seen.db')
const seeded = (db: Database.Database) => db.prepare("SELECT value FROM settings WHERE key = 'note_seen_seeded'").pluck().get()

it('moves them out of a database from before, and leaves nothing of their text there', () => {
  const db = open()
  migrate(db, MIGRATIONS.slice(0, -1))
  db.prepare('INSERT INTO note_seen VALUES (?, ?, ?, ?)').run('People/Ellery', 'h', 'PRIVATE-TEXT '.repeat(500), 1)
  db.exec("INSERT INTO settings VALUES ('note_seen_seeded', '1')")
  expect(openSeen(db, seenFile())).toBe(true)
  migrate(db)
  db.exec('VACUUM')
  expect(db.prepare('SELECT note_id, seen_at FROM note_seen').all()).toEqual([{ note_id: 'People/Ellery', seen_at: 1 }])
  expect(seeded(db)).toBe('1')
  db.close()
  expect(fs.readFileSync(path.join(dir, 'nocha.db')).includes('PRIVATE-TEXT')).toBe(false)
  expect(fs.readFileSync(seenFile()).includes('PRIVATE-TEXT')).toBe(true)
})

it('starts again when its file is gone, and not when it’s there', () => {
  const db = open()
  migrate(db)
  db.exec("INSERT INTO settings VALUES ('note_seen_seeded', '1')")
  expect(openSeen(db, seenFile())).toBe(false)
  expect(seeded(db)).toBeUndefined()
  db.exec("INSERT INTO settings VALUES ('note_seen_seeded', '2')")
  db.close()
  const again = open()
  openSeen(again, seenFile())
  expect(seeded(again)).toBe('2')
  again.close()
})

it('is where the app keeps them', () => {
  expect(live.prepare("SELECT 1 FROM main.sqlite_master WHERE name = 'note_seen'").get()).toBeUndefined()
  expect(live.prepare("SELECT 1 FROM seen.sqlite_master WHERE name = 'note_seen'").get()).toBeDefined()
})
