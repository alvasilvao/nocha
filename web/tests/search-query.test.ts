// Search's filters (lib/search-query.ts), and searchMessages / searchNotes with them.
import { describe, expect, it } from 'vitest'
import { dayStart, parseSearch } from '#/lib/search-query'

const now = new Date(2026, 11, 18, 15, 0)

describe('parseSearch', () => {
  it('takes filters out and leaves the words', () => {
    const q = parseSearch('arsenal in:#football from:@me has:links goals', now)
    expect(q.words).toBe('arsenal goals')
    expect(q.in).toBe('football')
    expect(q.from).toBe('me')
    expect(q.has).toEqual(['link'])
  })

  it('reads quoted values and days', () => {
    const q = parseSearch('in:"Training plans" after:2026-12-01 before:today', now)
    expect(q.in).toBe('Training plans')
    expect(q.after).toBe(new Date(2026, 11, 2).getTime())
    expect(q.before).toBe(new Date(2026, 11, 18).getTime())
    expect(q.words).toBe('')
  })

  it('on: and during: cover the day or month', () => {
    expect(parseSearch('on:yesterday', now)).toMatchObject({ after: new Date(2026, 11, 17).getTime(), before: new Date(2026, 11, 18).getTime() })
    expect(parseSearch('during:2026-02', now)).toMatchObject({ after: new Date(2026, 1, 1).getTime(), before: new Date(2026, 2, 1).getTime() })
  })

  it('keeps what isn’t a filter as words', () => {
    expect(parseSearch('has:cats before:soon note:x', now)).toMatchObject({ words: 'has:cats before:soon note:x', has: [] })
    expect(dayStart('2026-02-30')).toBeNull()
  })
})

describe('searchPosts with filters', async () => {
  const { postMessage } = await import('#/server/messages.server')
  const { searchPosts } = await import('#/server/search.server')
  const { db } = await import('#/server/db.server')
  const a = postMessage({ channel: 'sq-football', body: 'Arsenal won, see https://example.com/a', createdAt: new Date(2026, 11, 10).getTime() })
  const b = postMessage({ channel: 'sq-cycling', body: 'Arsenal of bikes ![x](https://example.com/x.png)', createdAt: new Date(2026, 11, 15).getTime() })
  const c = postMessage({ channel: 'sq-football', body: 'Quiet day', author: 'me', createdAt: new Date(2026, 11, 16).getTime() })
  postMessage({ channel: 'sq-football', body: 'A reply', threadId: c })
  db.prepare('INSERT INTO reactions (message_id, emoji, created_at) VALUES (?, ?, ?)').run(b, '👍', Date.now())
  const ids = (q: string) => searchPosts(q).map((h) => h.id)

  it('narrows words by channel, author, days and what posts hold', () => {
    expect(ids('arsenal').sort()).toEqual([a, b].sort())
    expect(ids('arsenal in:#sq-football')).toEqual([a])
    expect(ids('arsenal after:2026-12-12')).toEqual([b])
    expect(ids('arsenal before:2026-12-12')).toEqual([a])
    expect(ids('arsenal has:image')).toEqual([b])
    expect(ids('arsenal has:reaction')).toEqual([b])
  })

  it('lists posts by filters alone, newest first', () => {
    expect(ids('in:sq-football')).toEqual([c, a])
    expect(ids('from:me in:sq-football')).toEqual([c])
    expect(ids('has:thread in:sq-football')).toEqual([c])
    expect(ids('on:2026-12-16 in:sq-football')).toEqual([c])
    expect(searchPosts('in:sq-football')[1].snippet).toContain('Arsenal won')
  })
})
