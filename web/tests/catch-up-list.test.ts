// Catch up's list (server/catch-up.server.ts), and posts read or unread one by one (post_reads).
import { describe, expect, it } from 'vitest'
import { catchUp, catchUpPosts } from '#/server/catch-up.server'
import { channelPage, markPostRead, markPostsRead, moveCursor } from '#/server/channels.server'
import { db } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import { unreadTotal } from '#/server/push.server'
import { undoReads, undoable } from '#/server/undo-reads.server'
import { postUnreadNow, unreadNow } from '#/lib/outbox'
import type { Op } from '#/lib/outbox'

const DAY = 86_400_000
const inList = (channel: string) => catchUpPosts().filter((p) => p.channel.id === channel).map((p) => [p.title, p.unread])
const unread = (channel: string) => catchUp().find((c) => c.channel.id === channel)?.messages.map((m) => m.id) ?? []
const three = (channel: string) => ['# A', '# B', '# C'].map((body) => postMessage({ channel, body }))

describe('the list', () => {
  it('new and read posts, newest first; not mine, answers, hidden or muted ones, nor old ones once read', () => {
    const now = Date.now()
    const post = (channel: string, body: string, ago: number, more = {}) => postMessage({ channel, body, createdAt: now - ago, ...more })
    const old = post('l-old', '# Old', 31 * DAY)
    const older = post('l-one', '# Older\n\nIts first line', 2 * DAY)
    post('l-one', 'An answer', DAY, { threadId: older })
    const hidden = post('l-one', '# Hidden', DAY)
    db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(hidden)
    post('l-muted', '# Muted', DAY)
    db.prepare("UPDATE channels SET muted = 1 WHERE id = 'l-muted'").run()
    const newer = post('l-two', '# Newer', DAY)
    expect(catchUpPosts().map((p) => p.title)).toEqual(['Newer', 'Older', 'Old'])
    moveCursor('l-old', old, false)
    moveCursor('l-one', newer, false)
    post('l-one', 'My own', 0, { author: 'me' })
    moveCursor('l-one', newer + 1, false)
    expect(catchUpPosts()).toMatchObject([
      { title: 'Newer', text: '', replies: 0, unread: true },
      { title: 'Older', text: 'Its first line', replies: 1, unread: false },
    ])
  })
})

describe('one post marked', () => {
  it('read: the others stay unread, everywhere it counts', () => {
    const [a, b, c] = three('p-read')
    const total = unreadTotal()
    markPostRead(b, true)
    expect(unread('p-read')).toEqual([a, c])
    expect(unreadTotal()).toBe(total - 1)
    expect(inList('p-read')).toEqual([['C', true], ['B', false], ['A', true]])
    markPostRead(a, true)
    markPostRead(c, true)
    expect(unread('p-read')).toEqual([])
    // All read one by one: opening the channel has nothing to mark, and a new post is the only new one.
    expect(channelPage('p-read')).toMatchObject({ lastReadId: c })
    const d = postMessage({ channel: 'p-read', body: '# D' })
    expect(unread('p-read')).toEqual([d])
  })

  it('unread: only it, until its channel is read again', () => {
    const [a, , c] = three('p-unread')
    moveCursor('p-unread', c, false)
    markPostRead(a, false)
    expect(unread('p-unread')).toEqual([a])
    expect(channelPage('p-unread')).toMatchObject({ lastReadId: a - 1 })
    moveCursor('p-unread', c, false)
    expect(unread('p-unread')).toEqual([])
  })

  it('back and forth leaves nothing behind; Mark unread from here takes the later ones', () => {
    const [a, b, c] = three('p-back')
    markPostRead(b, true)
    markPostRead(b, false)
    expect(db.prepare('SELECT * FROM post_reads WHERE message_id = ?').all(b)).toEqual([])
    markPostRead(c, true)
    moveCursor('p-back', a, true)
    expect(unread('p-back')).toEqual([b, c])
  })

  it('Undo of Mark all read puts those back too, unless the channel was read further since', () => {
    const [a, b, c] = three('p-undo')
    const [x, , z] = three('p-further')
    moveCursor('p-undo', a, false)
    markPostRead(a, false)
    markPostRead(c, true)
    markPostRead(x, true)
    undoable('key-posts', () => markPostsRead())
    expect([unread('p-undo'), unread('p-further')]).toEqual([[], []])
    const later = postMessage({ channel: 'p-further', body: '# Later' })
    moveCursor('p-further', later, false)
    undoReads('key-posts')
    expect(unread('p-undo')).toEqual([a, b])
    expect(unread('p-further')).toEqual([])
    expect(z).toBeLessThan(later)
  })

  it('a reply, or a post that’s gone, is left alone', () => {
    const [a] = three('p-gone')
    const reply = postMessage({ channel: 'p-gone', body: 'r', threadId: a })
    markPostRead(reply, false)
    markPostRead(999_999, true)
    expect(db.prepare('SELECT * FROM post_reads WHERE message_id IN (?, 999999)').all(reply)).toEqual([])
  })
})

it('what waits to be sent shows at once: the post, and its channel’s count', () => {
  const op = (o: object) => ({ at: 0, ...o }) as Op
  const post = { id: 5, unread: true, channel: { id: 'c' } }
  const read = op({ kind: 'post-read', postId: 5, channelId: 'c', read: true, left: 2 })
  expect([postUnreadNow(post, [read]), unreadNow('c', 3, [read]), unreadNow('c', 2, [read])]).toEqual([false, 2, 2])
  const again = op({ kind: 'post-read', postId: 5, channelId: 'c', read: false, left: 3 })
  expect([postUnreadNow(post, [read, again]), unreadNow('c', 3, [read, again])]).toEqual([true, 3])
  expect(postUnreadNow(post, [op({ kind: 'all-read', notes: false })])).toBe(false)
  expect(postUnreadNow({ ...post, id: 6 }, [op({ kind: 'read-cursor', channelId: 'c', lastReadId: 5 })])).toBe(true)
})
