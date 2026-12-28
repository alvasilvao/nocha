// Reads sent late (a phone's outbox, src/lib/outbox.ts, while Nocha couldn't be reached) mean what
// was there when they were asked for: what came since stays unread (server/late.server.ts). And an
// answer in progress follows its post to a new version.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { LATE_MS, lateCutoff } from '#/server/late.server'
import { postMessage } from '#/server/messages.server'
import { NOTES_DIR } from '#/server/notes.server'
import { listNotifications, recordNotification, setNotificationsRead } from '#/server/notifications.server'
import { clearDueReminders, setReminder } from '#/server/reminders.server'
import { latestReplyId, markThreadRead, markThreadsRead } from '#/server/threads.server'
import { setTodoDone } from '#/server/todos.server'
import { vault } from './helpers'

const unreadReplies = (top: number) =>
  db.prepare(`SELECT COUNT(*) FROM messages WHERE thread_id = ? AND id > COALESCE((SELECT last_read_id FROM thread_reads WHERE thread_id = ?), 0)`)
    .pluck()
    .get(top, top) as number

describe('late reads', () => {
  it('a cutoff only for what was sent late', () => {
    const now = Date.now()
    expect(lateCutoff(now - 1000, now)).toBeUndefined()
    expect(lateCutoff(now - LATE_MS - 1, now)).toBe(now - LATE_MS - 1)
    expect(lateCutoff('x', now)).toBeUndefined()
  })

  it('threads: answers after the cutoff stay unread', () => {
    const top = postMessage({ channel: 'l-threads', body: '# Post' })
    const old = postMessage({ channel: 'l-threads', body: 'old', threadId: top })
    postMessage({ channel: 'l-threads', body: 'new', threadId: top })
    db.prepare('UPDATE messages SET stored_at = 1000 WHERE id = ?').run(old)
    markThreadsRead(undefined, 2_000)
    expect(unreadReplies(top)).toBe(1)
    markThreadsRead()
    expect(unreadReplies(top)).toBe(0)
  })

  it('one thread: an answer after the cutoff stays unread', () => {
    const top = postMessage({ channel: 'l-thread', body: '# Post' })
    const old = postMessage({ channel: 'l-thread', body: 'old', threadId: top })
    postMessage({ channel: 'l-thread', body: 'new', threadId: top })
    db.prepare('UPDATE messages SET stored_at = 1000 WHERE id = ?').run(old)
    markThreadRead(top, latestReplyId(top, 2_000))
    expect(unreadReplies(top)).toBe(1)
  })

  it('notifications: those sent after the cutoff stay unread', () => {
    const a = recordNotification({ kind: 'reminder', title: 'a', body: '', url: '/' }, 1_000)!
    const b = recordNotification({ kind: 'reminder', title: 'b', body: '', url: '/' }, Date.now())!
    setNotificationsRead('all', true, Date.now(), 2_000)
    const read = new Map(listNotifications().map((n) => [n.id, n.read]))
    expect(read.get(a)).toBeUndefined() // older than the 30 days kept: gone from the list
    expect(read.get(b)).toBe(false)
    setNotificationsRead('all')
    expect(listNotifications().find((n) => n.id === b)?.read).toBe(true)
  })

  it('a post stored after the cutoff stays unread, even dated before it (a job may date its post)', () => {
    const top = postMessage({ channel: 'l-stored', body: '# Post' })
    const asked = Date.now() - 2 * LATE_MS
    postMessage({ channel: 'l-stored', body: 'dated earlier', threadId: top, createdAt: asked - 60_000 })
    markThreadsRead(undefined, asked)
    expect(unreadReplies(top)).toBe(1)
  })

  it('reminders: only those a page showed are done', () => {
    const shown = postMessage({ channel: 'l-shown', body: '# Shown' })
    const not = postMessage({ channel: 'l-shown', body: '# Not shown' })
    setReminder(shown, Date.now() - 1_000)
    setReminder(not, Date.now() - 1_000)
    clearDueReminders('l-shown', undefined, [shown])
    expect(db.prepare('SELECT message_id FROM reminders WHERE message_id IN (?, ?)').pluck().all(shown, not)).toEqual([not])
  })

  it('reminders: one due after the cutoff stays', () => {
    const early = postMessage({ channel: 'l-rem', body: '# Early' })
    const late = postMessage({ channel: 'l-rem', body: '# Late' })
    const now = Date.now()
    setReminder(early, now - 10_000)
    setReminder(late, now - 1_000)
    clearDueReminders('l-rem', now - 5_000)
    const left = db.prepare('SELECT message_id FROM reminders WHERE message_id IN (?, ?)').pluck().all(early, late)
    expect(left).toEqual([late])
  })

  it('a to-do ticked offline is done on the day it was ticked', () => {
    vault({ T: '- [ ] call the bank\n' })
    const day = new Date(2026, 11, 18, 12)
    setTodoDone('T', 0, '- [ ] call the bank', true, day.getTime())
    expect(fs.readFileSync(path.join(NOTES_DIR, 'T.md'), 'utf8')).toContain('2026-12-18')
  })
})
