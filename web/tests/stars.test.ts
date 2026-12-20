// The side panel's order (server/stars.server.ts): channels oldest first until dragged or moved to
// the top; Starred in the order dragged; stars of notes and folders follow them when they're renamed,
// moved or deleted.
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { renameFolder, renameNote, trashFolder, trashNote } from '#/server/notes.server'
import { CHANNEL_ORDER, orderChannels, orderStars, setStar, stars } from '#/server/stars.server'
import { vault } from './helpers'

const order = () => db.prepare(`SELECT c.id FROM channels c ORDER BY ${CHANNEL_ORDER}`).pluck().all() as string[]
const addChannel = (id: string, at: number) =>
  db.prepare('INSERT INTO channels (id, name, label, created_at) VALUES (?, ?, ?, ?)').run(id, id, id, at)

beforeEach(() => {
  db.exec('DELETE FROM stars')
  db.exec("DELETE FROM channels WHERE id LIKE 't-%'")
  db.exec('UPDATE channels SET position = NULL')
})

describe('channel order', () => {
  it('is oldest first, then follows a drag, with new channels at the bottom', () => {
    const before = order()
    addChannel('t-b', 2_000_000_000_000)
    addChannel('t-a', 2_000_000_000_001)
    expect(order()).toEqual([...before, 't-b', 't-a'])

    orderChannels(['t-a', ...before, 't-b'])
    expect(order()).toEqual(['t-a', ...before, 't-b'])

    addChannel('t-c', 1) // made later, though its clock says older: still at the bottom
    expect(order().at(-1)).toBe('t-c')
  })

  it('moves one channel to the top, the rest keeping their order', () => {
    addChannel('t-x', 2_000_000_000_000)
    const before = order()
    orderChannels(['t-x'])
    expect(order()).toEqual(['t-x', ...before.filter((id) => id !== 't-x')])
  })
})

describe('Starred', () => {
  it('adds at the end, keeps a dragged order, and unstars', () => {
    setStar({ kind: 'channel', ref: 'general' }, true)
    setStar({ kind: 'note', ref: 'Inbox/Plan' }, true)
    setStar({ kind: 'folder', ref: 'Work' }, true)
    setStar({ kind: 'channel', ref: 'general' }, true) // twice: still once, in its place
    expect(stars().map((s) => s.ref)).toEqual(['general', 'Inbox/Plan', 'Work'])

    orderStars([{ kind: 'folder', ref: 'Work' }, { kind: 'channel', ref: 'general' }])
    expect(stars().map((s) => s.ref)).toEqual(['Work', 'general', 'Inbox/Plan'])

    setStar({ kind: 'channel', ref: 'general' }, false)
    expect(stars().map((s) => s.ref)).toEqual(['Work', 'Inbox/Plan'])
  })

  it('follows a note renamed or moved, and drops it when deleted', () => {
    vault({ 'Inbox/Plan': 'x' })
    setStar({ kind: 'note', ref: 'Inbox/Plan' }, true)
    renameNote('Inbox/Plan', 'Work/Plan B')
    expect(stars()).toEqual([{ kind: 'note', ref: 'Work/Plan B' }])
    trashNote('Work/Plan B')
    expect(stars()).toEqual([])
  })

  it('follows a folder renamed, with what is starred inside, and drops them when deleted', () => {
    vault({ 'Work/Plan': 'x', 'Work/Sub/Deep': 'y', 'Workshop/Other': 'z' })
    setStar({ kind: 'folder', ref: 'Work' }, true)
    setStar({ kind: 'note', ref: 'Work/Sub/Deep' }, true)
    setStar({ kind: 'folder', ref: 'Workshop' }, true) // shares the start of the name only
    renameFolder('Work', 'Jobs')
    expect(stars()).toEqual([
      { kind: 'folder', ref: 'Jobs' },
      { kind: 'note', ref: 'Jobs/Sub/Deep' },
      { kind: 'folder', ref: 'Workshop' },
    ])
    trashFolder('Jobs')
    expect(stars()).toEqual([{ kind: 'folder', ref: 'Workshop' }])
  })
})
