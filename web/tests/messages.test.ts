// Replies in threads, what Catch up and channel pages show, a post whose note can't be saved,
// and voice captures that fail.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { db } from '#/server/db.server'
import { syncFeeds } from '#/server/feeds.server'
import { PostRejected, channelMessages, drainOutbox, postMessage, unreadByChannel } from '#/server/messages.server'
import { NOTES_DIR, refresh } from '#/server/notes.server'
import { captureToToday } from '#/server/voice.server'
import { read, vault } from './helpers'

const threadOf = (id: number) => db.prepare('SELECT thread_id FROM messages WHERE id = ?').pluck().get(id)
const channelExists = (id: string) => !!db.prepare('SELECT 1 FROM channels WHERE id = ?').get(id)
const setRead = (channel: string, id: number) =>
  db
    .prepare(
      `INSERT INTO reads (channel_id, last_read_id) VALUES (?, ?)
       ON CONFLICT(channel_id) DO UPDATE SET last_read_id = excluded.last_read_id`,
    )
    .run(channel, id)

describe('replies', () => {
  it('go in the thread of the message they name', () => {
    const top = postMessage({ channel: 't-plain', body: 'Top' })
    const reply = postMessage({ channel: 't-plain', body: 'Reply', threadId: top })
    expect(threadOf(reply)).toBe(top)
  })

  it('to a reply go in its thread, not under the reply', () => {
    const top = postMessage({ channel: 't-nested', body: 'Top' })
    const reply = postMessage({ channel: 't-nested', body: 'Reply', threadId: top })
    const again = postMessage({ channel: 't-nested', body: 'Reply to the reply', threadId: reply })
    expect(threadOf(again)).toBe(top)
  })

  it('to a message a new version replaced go under the new version', () => {
    const v1 = postMessage({ channel: 't-moved', body: 'v1', source: 's', version: '1' })
    const v2 = postMessage({ channel: 't-moved', body: 'v2', source: 's', version: '2' })
    expect(v2).not.toBe(v1)
    const reply = postMessage({ channel: 't-moved', body: 'Reply to v1', threadId: v1 })
    expect(threadOf(reply)).toBe(v2)
  })

  it('to a message that isn’t there are refused, without creating the channel', () => {
    expect(() => postMessage({ channel: 't-missing', body: 'Reply', threadId: 999_999 })).toThrow(PostRejected)
    expect(channelExists('t-missing')).toBe(false)
  })

  it('to a message in another channel are refused', () => {
    const top = postMessage({ channel: 't-here', body: 'Top' })
    expect(() => postMessage({ channel: 't-there', body: 'Reply', threadId: top })).toThrow(/another channel/)
  })

  it('that can never fit are set aside from the outbox, not retried forever', () => {
    const outbox = path.join(process.env.NOCHA_HOME!, 'state', 'outbox')
    fs.mkdirSync(outbox, { recursive: true })
    fs.writeFileSync(path.join(outbox, 'reply.json'), JSON.stringify({ channel: 't-outbox', body: 'Reply', threadId: 999_999 }))
    drainOutbox(true)
    expect(fs.readdirSync(outbox)).toEqual(['reply.failed'])
  })
})

describe('catch up', () => {
  const card = (channel: string) => unreadByChannel(5).find((c) => c.channel.id === channel)

  it('shows the first unread messages and marks read only up to the last one shown', () => {
    const ids = Array.from({ length: 8 }, (_, i) => postMessage({ channel: 'cu-many', body: `m${i}` }))
    const c = card('cu-many')!
    expect(c.messages.map((m) => m.id)).toEqual(ids.slice(0, 5))
    expect(c.unread).toBe(8)
    expect(c.upToId).toBe(ids[4])
    // Mark read, as the page does: the three not shown are still unread next time.
    setRead('cu-many', c.upToId)
    const next = card('cu-many')!
    expect(next.messages.map((m) => m.id)).toEqual(ids.slice(5))
    expect(next.unread).toBe(3)
    expect(next.upToId).toBe(ids[7])
    setRead('cu-many', next.upToId)
    expect(card('cu-many')).toBeUndefined()
  })

  it('leaves out replies, hidden messages and muted channels', () => {
    const top = postMessage({ channel: 'cu-mixed', body: 'Top' })
    postMessage({ channel: 'cu-mixed', body: 'Reply', threadId: top })
    const hidden = postMessage({ channel: 'cu-mixed', body: 'Hidden' })
    db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(hidden)
    const c = card('cu-mixed')!
    expect(c.messages.map((m) => m.body)).toEqual(['Top'])
    expect(c.unread).toBe(1)

    postMessage({ channel: 'cu-muted', body: 'Shh' })
    db.prepare(`UPDATE channels SET muted = 1 WHERE id = 'cu-muted'`).run()
    expect(card('cu-muted')).toBeUndefined()
  })
})

describe('a channel page', () => {
  const ids = (rows: { id: number }[]) => rows.map((r) => r.id)
  const posts = Array.from({ length: 12 }, (_, i) => postMessage({ channel: 'ch-window', body: `m${i}` }))

  it('shows the latest messages', () => {
    expect(ids(channelMessages('ch-window', undefined, 3, 5))).toEqual(posts.slice(-3))
  })

  it('opened at an older message, shows it and what follows, even past the cap', () => {
    // posts[2] is 10 back: further than the cap of 5 reaches from the newest.
    expect(ids(channelMessages('ch-window', posts[2], 3, 5))).toEqual(posts.slice(2, 7))
    expect(ids(channelMessages('ch-window', posts[8], 3, 5))).toEqual(posts.slice(8))
  })

  it('opened at a recent message, shows the latest as usual', () => {
    expect(ids(channelMessages('ch-window', posts[11], 3, 5))).toEqual(posts.slice(-3))
  })
})

describe('a post whose message can’t be saved', () => {
  const failingInserts = <T>(fn: () => T) => {
    db.exec(`CREATE TRIGGER no_posts BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'disk full'); END`)
    try {
      return fn()
    } finally {
      db.exec('DROP TRIGGER no_posts')
    }
  }
  const mine = () => db.prepare(`SELECT COUNT(*) FROM messages WHERE author = 'me' AND note_id LIKE 'Jobs/%'`).pluck().get()

  it('leaves no note (nor folder) behind to be taken for mine', () => {
    vault({})
    const post = { channel: 'undo-new', channelInfo: { label: 'Undo New' }, body: '# Score', note: '2026-12-14' }
    failingInserts(() => expect(() => postMessage(post)).toThrow('disk full'))
    expect(fs.existsSync(path.join(NOTES_DIR, 'Jobs', 'Undo New'))).toBe(false)
    syncFeeds()
    expect(mine()).toBe(0)
    // Sent again once Nocha is fine: posted as the bot's, in the folder named after its label.
    postMessage(post)
    expect(read('Jobs/Undo New/2026-12-14')).toBe('# Score\n')
  })

  it('puts a note it rewrote back as it was', () => {
    vault({})
    postMessage({ channel: 'undo-old', channelInfo: { label: 'Undo Old' }, body: 'v1', note: 'n', source: 'undo', version: '1' })
    failingInserts(() =>
      expect(() => postMessage({ channel: 'undo-old', body: 'v2', note: 'n', source: 'undo', version: '2' })).toThrow('disk full'),
    )
    expect(read('Jobs/Undo Old/n')).toBe('v1\n')
    syncFeeds()
    expect(mine()).toBe(0)
  })
})

describe('a voice capture', () => {
  it('reports a failed save as it is, not as an edit getting in the way', () => {
    vault({})
    const d = new Date(2026, 11, 14, 9, 30)
    const id = captureToToday('first', d).id
    const dir = path.dirname(path.join(NOTES_DIR, id))
    fs.chmodSync(dir, 0o555) // can't write the note's folder
    try {
      expect(() => captureToToday('second', d)).toThrow(/EACCES|permission/i)
    } finally {
      fs.chmodSync(dir, 0o755)
      refresh({ force: true })
    }
  })
})

describe('telling open pages', () => {
  it('only when a post changed something', async () => {
    const { bus } = await import('#/server/bus.server')
    const heard: string[] = []
    const on = (e: { channel: string }) => heard.push(e.channel)
    bus.on('change', on)
    try {
      postMessage({ channel: 't-quiet', body: 'v1', source: 'q', version: '1' })
      expect(heard.filter((c) => c === 't-quiet')).toHaveLength(1)
      // The same version again (a job's sync rerun): nothing new.
      postMessage({ channel: 't-quiet', body: 'v1', source: 'q', version: '1' })
      expect(heard.filter((c) => c === 't-quiet')).toHaveLength(1)
      // New meta on it: pages may show it.
      postMessage({ channel: 't-quiet', body: 'v1', source: 'q', version: '1', meta: { claudeSession: 'x' } })
      postMessage({ channel: 't-quiet', body: 'v1', source: 'q', version: '1', meta: { claudeSession: 'x' } })
      expect(heard.filter((c) => c === 't-quiet')).toHaveLength(2)
      postMessage({ channel: 't-quiet', body: 'v2', source: 'q', version: '2' })
      expect(heard.filter((c) => c === 't-quiet')).toHaveLength(3)
    } finally {
      bus.off('change', on)
    }
  })
})

describe('who posts in a channel', () => {
  const author = (id: number) => db.prepare('SELECT author_name, author_icon FROM messages WHERE id = ?').get(id)
  it('is its agent, when channelInfo.bot says so, and stays it as the channel or agent changes', () => {
    const before = postMessage({ channel: 'ag-rust', channelInfo: { label: 'Rust', icon: '🦀' }, body: 'Lesson 1' })
    expect(author(before)).toEqual({ author_name: 'Rust', author_icon: '🦀' })
    const a = postMessage({ channel: 'ag-rust', channelInfo: { label: 'Rust', icon: '🦀', bot: { label: 'Tutor', icon: '🎓' } }, body: 'Lesson 2' })
    // Earlier posts too: the channel's bot is shown as who posts now.
    expect(author(before)).toEqual({ author_name: 'Tutor', author_icon: '🎓' })
    expect(author(a)).toEqual({ author_name: 'Tutor', author_icon: '🎓' })
    // A post without channelInfo, an answer in its thread: the agent too.
    const answer = postMessage({ channel: 'ag-rust', threadId: a, body: 'Sure' })
    expect(author(answer)).toEqual({ author_name: 'Tutor', author_icon: '🎓' })
    // The channel renamed: its posts stay the agent's.
    postMessage({ channel: 'ag-rust', channelInfo: { label: 'Rust lang', bot: { label: 'Tutor', icon: '🎓' } }, body: 'Lesson 3' })
    expect(author(a)).toEqual({ author_name: 'Tutor', author_icon: '🎓' })
    // The agent renamed.
    postMessage({ channel: 'ag-rust', channelInfo: { bot: { label: 'Teacher', icon: '👩‍🏫' } }, body: 'Lesson 4' })
    expect(author(before)).toEqual({ author_name: 'Teacher', author_icon: '👩‍🏫' })
  })

  it('refuses a bot that is not an object', () => {
    expect(() => postMessage({ channel: 'ag-x', channelInfo: { bot: 'Tutor' } as never, body: 'x' })).toThrow(PostRejected)
  })
})
