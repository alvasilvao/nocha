// Undo in Catch up and New in notes (server/undo-reads.server.ts): what a mark changed, as it was.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { catchUp } from '#/server/catch-up.server'
import { markChannelRead, markEverythingRead, markPostsRead, moveCursor } from '#/server/channels.server'
import { db } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { newRunCount, newRuns, markSeen } from '#/server/notes-new.server'
import { NOTES_DIR, refresh } from '#/server/notes.server'
import { recordNotification, postTarget, unreadNotifications } from '#/server/notifications.server'
import { clearDueReminders } from '#/server/reminders.server'
import { undoReads, undoable } from '#/server/undo-reads.server'
import { vault } from './helpers'

const rows = (sql: string) => db.prepare(sql).all()
const state = () => ({
  reads: rows('SELECT * FROM reads ORDER BY channel_id'),
  threads: rows('SELECT * FROM thread_reads ORDER BY thread_id'),
  reminders: rows('SELECT * FROM reminders ORDER BY message_id'),
  unread: rows('SELECT id FROM notifications WHERE read_at IS NULL ORDER BY id'),
})
const card = (id: string) => catchUp().find((c) => c.channel.id === id)
const remind = (id: number) => {
  const due = Date.now() - 5 * 60_000
  db.prepare('INSERT INTO reminders (message_id, due_at, fired_at, created_at) VALUES (?, ?, ?, ?)').run(id, due, due, due)
  recordNotification({ kind: 'reminder', title: 'r', body: '', url: '/', target: postTarget(id) })
}

describe('undo of Mark read', () => {
  it('posts, a reminder and its notification, with one key for both changes', () => {
    const old = postMessage({ channel: 'u-card', body: '# Old' })
    moveCursor('u-card', old, false)
    remind(old)
    const last = postMessage({ channel: 'u-card', body: '# New' })
    const before = state()
    const mark = () => {
      undoable('key-card-1', () => moveCursor('u-card', last, false))
      undoable('key-card-1', () => void clearDueReminders('u-card', undefined, [old]))
    }
    mark()
    expect(card('u-card')).toBeUndefined()
    mark() // sent twice: the answer was lost
    expect(undoReads('key-card-1')).toBe(true)
    expect(state()).toEqual(before)
    expect(card('u-card')).toMatchObject({ unread: 1 })
  })

  it('leaves a channel read further since, and says when a key isn’t known', () => {
    const a = postMessage({ channel: 'u-further', body: '# A' })
    undoable('key-further', () => moveCursor('u-further', a, false))
    const b = postMessage({ channel: 'u-further', body: '# B' })
    moveCursor('u-further', b, false)
    undoReads('key-further')
    expect(card('u-further')).toBeUndefined()
    expect(undoReads('key-unknown')).toBe(false)
  })

  it('Mark all read: channels, threads, reminders and notifications', () => {
    const top = postMessage({ channel: 'u-all', body: '# Post' })
    postMessage({ channel: 'u-all', body: 'an answer', threadId: top })
    remind(top)
    const before = state()
    undoable('key-all-reads', () => markEverythingRead(false))
    expect(catchUp()).toEqual([])
    expect(unreadNotifications()).toBe(0)
    undoReads('key-all-reads')
    expect(state()).toEqual(before)
  })

  it('Catch up’s Mark all read: posts, not threads nor reminders', () => {
    const top = postMessage({ channel: 'u-posts', body: '# Post' })
    postMessage({ channel: 'u-posts', body: 'an answer', threadId: top })
    remind(top)
    const before = state()
    undoable('key-all-posts', () => markPostsRead())
    expect(catchUp()).toEqual([])
    const { reads: _, ...others } = before
    expect(state()).toMatchObject(others)
    undoReads('key-all-posts')
    expect(state()).toEqual(before)
  })

  it('a DM marked read: its answers too; a channel leaves its threads', () => {
    const asked = (channel: string) => {
      const q = postMessage({ channel, body: 'A question', author: 'me' })
      postMessage({ channel, body: 'an answer', threadId: q })
      markChannelRead(channel, true)
      return db.prepare('SELECT last_read_id FROM thread_reads WHERE thread_id = ?').pluck().get(q)
    }
    expect(asked('dm-tutor')).toBeTruthy()
    expect(asked('u-not-dm')).toBeUndefined()
  })
})

describe('undo of Mark seen', () => {
  const write = (id: string, body: string) => {
    fs.writeFileSync(path.join(NOTES_DIR, `${id}.md`), body)
    refresh({ force: true })
  }

  it('the note’s news is as it was, for one seen before and a new one', async () => {
    vault({ Trip: 'Berlin\n' })
    newRunCount() // tracking starts
    write('Trip', 'Berlin\nHamburg\n')
    write('Fresh', 'All new\n')
    const before = await newRuns()
    const notes = before.flatMap((r) => r.notes.map((n) => ({ id: n.id, hash: n.hash })))
    expect(notes.map((n) => n.id).sort()).toEqual(['Fresh', 'Trip'])
    undoable('key-notes-1', () => markSeen(notes), notes.map((n) => n.id))
    expect(await newRuns()).toEqual([])
    undoReads('key-notes-1')
    expect(await newRuns()).toEqual(before)
  })
})
