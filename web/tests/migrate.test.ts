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
