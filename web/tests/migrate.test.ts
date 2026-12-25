// A database from a newer Nocha is opened only if its tables are ones this code knows (server/db.server.ts).
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate } from '#/server/db.server'

const first = ['CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)']

describe('a newer database', () => {
  it('is refused when its tables changed', () => {
    const db = new Database(':memory:')
    migrate(db, [...first, 'CREATE TABLE more (x)'])
    expect(() => migrate(db, first)).toThrow(/newer Nocha/)
    expect(db.pragma('user_version', { simple: true })).toBe(2)
  })

  it('is opened when only an index was added', () => {
    const db = new Database(':memory:')
    migrate(db, first)
    migrate(db, [...first, 'CREATE INDEX i ON settings (value)'])
    expect(() => migrate(db, first)).not.toThrow()
  })
})

describe('#general, gone', () => {
  // A database just before the migration (51 of them had run), with #general and another channel.
  const before = () => {
    const db = new Database(':memory:')
    migrate(db)
    db.pragma('user_version = 51')
    const channel = db.prepare('INSERT INTO channels (id, name, icon, label, created_at) VALUES (?, ?, ?, ?, 0)')
    for (const id of ['general', 'picks']) channel.run(id, id, '💬', id)
    db.exec(`INSERT INTO reads (channel_id, last_read_id) VALUES ('general', 1);
      INSERT INTO stars (kind, ref, position) VALUES ('channel', 'general', 1);`)
    return db
  }
  const post = (db: Database.Database, channel: string) =>
    db.prepare("INSERT INTO messages (channel_id, author, author_name, body, created_at) VALUES (?, 'picks', 'Picks', 'Read this', 0)").run(channel).lastInsertRowid
  const has = (db: Database.Database) => ['channels WHERE id', 'reads WHERE channel_id', 'stars WHERE ref'].map((w) => db.prepare(`SELECT COUNT(*) FROM ${w} = 'general'`).pluck().get())

  it('goes when its posts left, what was saved from them with them', () => {
    const db = before()
    db.prepare("INSERT INTO saved (kind, message_id, channel_id, url, created_at) VALUES ('read', ?, 'general', 'https://a.b', 0)").run(post(db, 'picks'))
    migrate(db)
    expect(has(db)).toEqual([0, 0, 0])
    expect(db.prepare('SELECT channel_id FROM saved').pluck().all()).toEqual(['picks'])
  })

  it('stays while a post is in it', () => {
    const db = before()
    post(db, 'general')
    migrate(db)
    expect(has(db)).toEqual([1, 1, 1])
  })
})
