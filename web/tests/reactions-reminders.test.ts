// Reactions (one of each emoji per message, toggled, moving to a new version) and reminders (due →
// counted unread and pushed once; seen → cleared; only on posts). The push service is never called.
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { postMessage, unreadByChannel } from '#/server/messages.server'
import type { Payload, Subscription } from '#/server/push.server'
import { flushAll, saveSubscription, setSender, unreadTotal } from '#/server/push.server'
import { allReactions, isEmoji, setReaction } from '#/server/reactions.server'
import { allReminders, clearDueReminders, dueReminders, fireDue, setReminder } from '#/server/reminders.server'
import { vault } from './helpers'

process.env.VAPID_PUBLIC_KEY = 'test-public'
process.env.VAPID_PRIVATE_KEY = 'test-private'

let sent: Payload[] = []
setSender(async (_sub: Subscription, body) => {
  sent.push(JSON.parse(body))
  return { statusCode: 201 }
})

beforeEach(async () => {
  await flushAll()
  sent = []
  db.prepare('DELETE FROM push_subscriptions').run()
  saveSubscription({ endpoint: 'https://web.push.apple.com/phone', keys: { p256dh: 'BPk-test_key', auth: 'auth_key' }, label: 'phone' })
})

/** All of a channel read, so only reminders count. */
const readAll = (channel: string) =>
  db
    .prepare(`INSERT OR REPLACE INTO reads (channel_id, last_read_id) VALUES (?, (SELECT MAX(id) FROM messages WHERE channel_id = ?))`)
    .run(channel, channel)

describe('reactions', () => {
  it('toggle, one of each emoji, in the order added; only emoji', () => {
    const m = postMessage({ channel: 'r-react', body: 'Hello' })
    expect(setReaction(m, '👍').on).toBe(true)
    expect(setReaction(m, '🎉').on).toBe(true)
    expect(setReaction(m, '👍', true).on).toBe(true) // already there
    expect(allReactions().get(m)).toEqual(['👍', '🎉'])
    expect(setReaction(m, '👍').on).toBe(false)
    expect(allReactions().get(m)).toEqual(['🎉'])
    for (const e of ['👍🏽', '❤️', '🇸🇪', '👨‍👩‍👧', '#️⃣']) expect(isEmoji(e)).toBe(true)
    for (const e of ['x', '1', '', '<b>', '👍 hi', '🎉'.repeat(10)]) expect(isEmoji(e)).toBe(false)
    expect(() => setReaction(m, 'lol')).toThrow()
    expect(() => setReaction(999_999, '👍')).toThrow()
  })

  it('move to a new version of the post, and go with a deleted one', () => {
    vault({})
    const v1 = postMessage({ channel: 'r-move', body: 'v1', source: 'job:r-move', version: '1' })
    setReaction(v1, '👀')
    setReminder(v1, Date.now() + 3_600_000)
    const v2 = postMessage({ channel: 'r-move', body: 'v2', source: 'job:r-move', version: '2' })
    expect(v2).not.toBe(v1)
    expect(allReactions().get(v2)).toEqual(['👀'])
    expect(allReminders().has(v2)).toBe(true)
    expect(allReactions().has(v1)).toBe(false)
    db.prepare('DELETE FROM messages WHERE id = ?').run(v2)
    expect(allReactions().has(v2)).toBe(false)
    expect(allReminders().has(v2)).toBe(false)
  })
})

describe('reminders', () => {
  it('a pending one counts nothing; due, it counts unread once and pushes once; seen, it is gone', async () => {
    const m = postMessage({ channel: 'r-due', body: '# Read this again' })
    readAll('r-due')
    const before = unreadTotal()
    setReminder(m, Date.now() + 3_600_000)
    await fireDue()
    expect(dueReminders('r-due')).toEqual([])
    expect(sent).toHaveLength(0)

    // It comes due (as if an hour went by).
    db.prepare('UPDATE reminders SET due_at = ? WHERE message_id = ?').run(Date.now() - 1000, m)
    expect(dueReminders('r-due')).toEqual([m])
    await fireDue()
    await fireDue()
    expect(unreadTotal()).toBe(before + 1) // on Reminders, not in its channel
    expect(unreadByChannel().find((c) => c.channel.id === 'r-due')).toBeUndefined()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ title: expect.stringContaining('Reminder'), body: 'Read this again', url: `/messages/${m}` })

    expect(clearDueReminders('r-due')).toBe(1)
    expect(dueReminders('r-due')).toEqual([])
    expect(unreadTotal()).toBe(before)
  })

  it('two checks at once (setReminder and the timer) push a due reminder once', async () => {
    // Two due: the first check pauses on the first push while the second check starts.
    const ids = [postMessage({ channel: 'r-race', body: 'One' }), postMessage({ channel: 'r-race', body: 'Two' })]
    for (const m of ids) {
      setReminder(m, Date.now() + 3_600_000)
      db.prepare('UPDATE reminders SET due_at = ? WHERE message_id = ?').run(Date.now() - 1000, m)
    }
    await Promise.all([fireDue(), fireDue()])
    for (const m of ids) expect(sent.filter((p) => p.url === `/messages/${m}`)).toHaveLength(1)
  })

  it('a new time replaces the old and fires again; clearing a channel leaves pending ones', async () => {
    const a = postMessage({ channel: 'r-more', body: 'A' })
    const b = postMessage({ channel: 'r-more', body: 'B' })
    setReminder(a, Date.now() - 1000)
    await fireDue()
    expect(sent).toHaveLength(1)
    setReminder(a, Date.now() - 500) // set again: fires again
    await fireDue()
    expect(sent).toHaveLength(2)
    setReminder(b, Date.now() + 3_600_000)
    clearDueReminders('r-more')
    expect([...allReminders().keys()].filter((id) => id === a || id === b)).toEqual([b])
    setReminder(b, null)
    expect(allReminders().has(b)).toBe(false)
  })

  it('only on a visible post, within a year', () => {
    vault({})
    const post = postMessage({ channel: 'r-rules', body: 'Post' })
    const reply = postMessage({ channel: 'r-rules', body: 'Reply', author: 'me', threadId: post })
    expect(() => setReminder(reply, Date.now() + 60_000)).toThrow(/reply/)
    expect(() => setReminder(post, Date.now() - 3_600_000)).toThrow()
    expect(() => setReminder(post, Date.now() + 400 * 86_400_000)).toThrow()
    db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(post)
    expect(() => setReminder(post, Date.now() + 60_000)).toThrow()
  })

  it('a hidden post’s due reminder neither counts nor pushes', async () => {
    const m = postMessage({ channel: 'r-hidden', body: 'Gone' })
    readAll('r-hidden')
    setReminder(m, Date.now() + 60_000)
    db.prepare('UPDATE reminders SET due_at = ? WHERE message_id = ?').run(Date.now() - 1000, m)
    db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(m)
    expect(dueReminders('r-hidden')).toEqual([])
    await fireDue()
    expect(sent).toHaveLength(0)
  })
})
