// Deleting a note or folder, and getting it back or gone (server/trash.server.ts).
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { syncFeeds } from '#/server/feeds.server'
import { NOTES_DIR, trashFolder, trashNote } from '#/server/notes.server'
import { emptyTrash, listTrash, restoreTrashed } from '#/server/trash.server'
import { setStar, stars } from '#/server/stars.server'
import { read, vault } from './helpers'

beforeEach(() => db.exec('DELETE FROM stars'))

const posts = () => db.prepare('SELECT id, note_id, hidden_at FROM messages WHERE note_id LIKE ? ORDER BY id').all('Daily/%')

describe('undo of a delete', () => {
  it('puts a note back with its star, and its post as it was (not a new one)', () => {
    vault({ 'Daily/2026-01-02': 'a day' })
    syncFeeds({ force: true })
    setStar({ kind: 'note', ref: 'Daily/2026-01-02' }, true)
    const before = posts()
    expect(before).toHaveLength(1)

    const key = trashNote('Daily/2026-01-02')!
    syncFeeds({ force: true })
    expect(read('Daily/2026-01-02')).toBeNull()
    expect(posts()).toEqual([])

    restoreTrashed(key)
    syncFeeds({ force: true })
    expect(read('Daily/2026-01-02')).toBe('a day')
    expect(posts()).toEqual(before)
    expect(stars()).toEqual([{ kind: 'note', ref: 'Daily/2026-01-02' }])
    expect(() => restoreTrashed(key)).toThrow('no longer')
  })

  it('puts a folder back with everything in it', () => {
    vault({ 'Work/Plan': 'x', 'Work/Sub/Deep': 'y' })
    setStar({ kind: 'folder', ref: 'Work' }, true)
    const key = trashFolder('Work')!
    expect(read('Work/Sub/Deep')).toBeNull()
    restoreTrashed(key)
    expect([read('Work/Plan'), read('Work/Sub/Deep')]).toEqual(['x', 'y'])
    expect(stars()).toEqual([{ kind: 'folder', ref: 'Work' }])
  })

  it('overwrites nothing when the name has been taken since: restores beside it', () => {
    vault({ Plan: 'old' })
    const key = trashNote('Plan')!
    fs.writeFileSync(path.join(NOTES_DIR, 'Plan.md'), 'new') // not vault(): that empties .trash too
    expect(restoreTrashed(key).to).toBe('Plan 2')
    expect([read('Plan'), read('Plan 2')]).toEqual(['new', 'old'])
  })
})

describe('the trash', () => {
  it('lists what was deleted, also by others, and empties only what it was given', () => {
    vault({ 'Work/Plan': 'x', Keep: 'k' })
    const mine = trashNote('Work/Plan')!
    fs.writeFileSync(path.join(NOTES_DIR, '.trash', 'From Obsidian.md'), 'o')
    expect(listTrash().map((i) => i.from).sort()).toEqual(['From Obsidian', 'Work/Plan'])
    expect(restoreTrashed('From Obsidian.md').to).toBe('From Obsidian')
    expect(() => restoreTrashed('../Keep.md')).toThrow()
    expect(emptyTrash(['..', '../Keep.md', mine])).toBe(1)
    expect(listTrash()).toEqual([])
    expect(read('Keep')).toBe('k')
  })
})
