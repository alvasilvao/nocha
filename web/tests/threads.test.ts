// Threads: which replies start the bot, unread answers, the thread note, a new version of the post,
// and status updates from bin/bot-reply. the reply command is never started: setLauncher replaces it.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '#/server/db.server'
import { postMessage, unreadByChannel } from '#/server/messages.server'
import { flushAll } from '#/server/push.server'
import { clearRuns } from '#/server/answer-runs.server'
import { REPLIES_DIR, agentMarks, applyStatus, checkStatus, setLauncher, startReply } from '#/server/answers.server'
import { postNoteOfThreadNote, threadNoteOf } from '#/server/thread-notes.server'
import { UNREAD_REPLY, markThreadRead, markThreadUnread, markThreadsRead, threadInfo, listThreads, threadRows, unreadThreadCount } from '#/server/threads.server'
import { unreadTotal } from '#/server/push.server'
import { read, vault } from './helpers'

// The reply command's `running <unit>`, as the silent-run check asks it (the launcher is replaced below).
const unit = vi.hoisted(() => ({ state: 'active', asked: 0 }))
vi.mock('node:child_process', async (real) => ({
  ...(await real<typeof import('node:child_process')>()),
  execFile: (_cmd: string, _args: string[], _opts: unknown, done: (e: Error | null, out: string) => void) => {
    unit.asked++
    setImmediate(() => done(unit.state === 'active' ? null : new Error('exit 3'), unit.state + '\n'))
  },
}))

/** Unread answers in a channel's threads (UNREAD_REPLY, as the sidebar and push count them). */
const unreadReplies = (channelId: string) =>
  db.prepare(`SELECT COUNT(*) FROM messages t WHERE t.channel_id = ? AND ${UNREAD_REPLY}`).pluck().get(channelId) as number

let launched: { unit: string; specFile: string }[] = []
setLauncher(async (unit, specFile) => {
  launched.push({ unit, specFile })
})

beforeEach(async () => {
  await flushAll()
  launched = []
  clearRuns()
})

let n = 0
/** A job's post from a Claude run, as job-session posts it. */
const S1 = '11111111-2222-4333-8444-555555555555'
const S2 = '66666666-7777-4888-9999-aaaaaaaaaaaa'
const jobPost = (channel: string, meta: Record<string, string> = { claudeSession: S1, job: channel }) =>
  postMessage({ channel, body: `# Result ${++n}\n\n### 1 · First\nText`, note: `day-${n}`, meta, channelInfo: { label: channel } })
const mine = (channel: string, threadId: number, body = 'A question?') => postMessage({ channel, body, author: 'me', threadId })
const answer = (channel: string, threadId: number, meta: Record<string, unknown> = {}) =>
  postMessage({ channel, body: 'An answer', threadId, meta })

describe('who can reply', () => {
  it('every post takes replies, a reply does not; the bot answers only on a post from a Claude run', () => {
    vault({})
    const job = jobPost('t-who')
    const plain = postMessage({ channel: 't-who', body: 'no session' })
    const me = postMessage({ channel: 't-who', body: 'mine', author: 'me', meta: { claudeSession: S1 } })
    const reply = mine('t-who', job)
    const info = threadInfo([job, plain, me, reply])
    expect([job, plain, me, reply].map((id) => info.get(id)!.canReply)).toEqual([true, true, true, false])
    expect([job, plain, me, reply].map((id) => info.get(id)!.botAnswers)).toEqual([true, false, false, false])
  })

  it('a reply on a post without a bot starts no run', async () => {
    vault({})
    const plain = postMessage({ channel: 't-nobot', body: 'no session' })
    const r = mine('t-nobot', plain)
    expect(threadRows(plain)!.replies.map((x) => x.id)).toEqual([r])
    await expect(startReply(r)).rejects.toThrow()
    expect(launched).toHaveLength(0)
  })

  it('only a UUID session counts: a glob or a flag is not one', async () => {
    vault({})
    for (const claudeSession of ['*', '--dangerously-skip-permissions', '../x', S2.toUpperCase()]) {
      const p = jobPost('t-uuid', { claudeSession })
      expect(threadInfo([p]).get(p)!.botAnswers).toBe(false)
      await expect(startReply(mine('t-uuid', p))).rejects.toThrow()
    }
    // An answer carrying a bad session: the next reply continues the post's instead.
    const p = jobPost('t-uuid')
    answer('t-uuid', p, { claudeSession: '*' })
    const r = mine('t-uuid', p)
    await startReply(r)
    expect(JSON.parse(fs.readFileSync(path.join(REPLIES_DIR(), `${r}.json`), 'utf8')).session).toBe(S1)
  })

  it('my reply starts one run with a spec; a bot answer or a post without a session starts none', async () => {
    vault({})
    const job = jobPost('t-start')
    const reply = mine('t-start', job)
    await startReply(reply)
    expect(launched).toHaveLength(1)
    expect(launched[0].unit).toMatch(new RegExp(`^nocha-reply-${reply}-`))
    const spec = JSON.parse(fs.readFileSync(path.join(REPLIES_DIR(), `${reply}.json`), 'utf8'))
    expect(spec).toMatchObject({ replyId: reply, threadId: job, job: 't-start', session: S1, text: 'A question?' })
    // Twice: still one.
    await startReply(reply)
    expect(launched).toHaveLength(1)

    const bot = answer('t-start', job)
    await expect(startReply(bot)).rejects.toThrow()
    const plain = postMessage({ channel: 't-start', body: 'no session' })
    await expect(startReply(mine('t-start', plain))).rejects.toThrow()
    expect(launched).toHaveLength(1)
  })

  it('the next reply continues the latest answer’s conversation', async () => {
    vault({})
    const job = jobPost('t-chain')
    mine('t-chain', job)
    answer('t-chain', job, { claudeSession: S2 })
    const second = mine('t-chain', job, 'And then?')
    await startReply(second)
    const spec = JSON.parse(fs.readFileSync(path.join(REPLIES_DIR(), `${second}.json`), 'utf8'))
    expect(spec.session).toBe(S2)
    expect(spec.history.map((h: { who: string }) => h.who)).toEqual(['me', 'bot'])
  })
})

describe('a job replying under my post (threadNote)', () => {
  const myNote = (channel: string) => {
    const id = postMessage({ channel, body: 'My day', author: 'me', note: `day-${++n}` })
    return { id, note: db.prepare('SELECT note_id FROM messages WHERE id = ?').pluck().get(id) as string }
  }
  const jobReply = (channel: string, note: string, meta: Record<string, unknown> = { claudeSession: S1, job: 'daily-review' }) =>
    postMessage({ channel, threadNote: note, body: 'Organized: 2 to do', author: 'daily-review', authorName: 'Daily review', meta })

  it('goes in the thread of the note’s post; a note with no post, or in another channel, is refused', () => {
    vault({})
    const { id, note } = myNote('t-under')
    const r = jobReply('t-under', note)
    expect(threadRows(id)!.replies.map((x) => x.id)).toEqual([r])
    expect(() => jobReply('t-under', 'Daily/nope')).toThrow(/no post for that note/)
    expect(() => jobReply('t-under-2', note)).toThrow(/another channel/)
    expect(() => postMessage({ channel: 't-under', threadNote: note, threadId: id, body: 'x' })).toThrow(/not both/)
  })

  it('makes my post answerable: my reply resumes the job’s session in the job’s folder', async () => {
    vault({})
    const { id, note } = myNote('t-under-run')
    expect(threadInfo([id]).get(id)!.botAnswers).toBe(false)
    jobReply('t-under-run', note)
    expect(threadInfo([id]).get(id)!.botAnswers).toBe(true)
    const reply = mine('t-under-run', id, 'You missed the dentist')
    await startReply(reply)
    const spec = JSON.parse(fs.readFileSync(path.join(REPLIES_DIR(), `${reply}.json`), 'utf8'))
    expect(spec).toMatchObject({ threadId: id, job: 'daily-review', session: S1, channel: 't-under-run' })
  })

  it('a bot reply without a job, or without a session, does not', () => {
    vault({})
    const a = myNote('t-under-no')
    jobReply('t-under-no', a.note, { claudeSession: S1 })
    const b = myNote('t-under-no')
    jobReply('t-under-no', b.note, { job: 'daily-review' })
    const info = threadInfo([a.id, b.id])
    expect([a.id, b.id].map((x) => info.get(x)!.botAnswers)).toEqual([false, false])
  })
})

describe('unread', () => {
  it('an answer is unread in its thread and channel; mine is not; reading the thread clears it', async () => {
    vault({})
    const job = jobPost('t-unread')
    db.prepare(`INSERT OR REPLACE INTO reads (channel_id, last_read_id) VALUES ('t-unread', ?)`).run(job)
    const before = unreadTotal()
    const q = mine('t-unread', job)
    expect(unreadReplies('t-unread')).toBe(0)
    markThreadRead(job, q)
    answer('t-unread', job)
    expect(unreadReplies('t-unread')).toBe(1)
    expect(threadInfo([job]).get(job)!.unread).toBe(1)
    expect(unreadTotal()).toBe(before + 1)
    markThreadRead(job)
    expect(unreadReplies('t-unread')).toBe(0)
    expect(unreadTotal()).toBe(before)
  })

  it('marked unread again: the latest answer, or from a reply on; my own replies never are', () => {
    vault({})
    const job = jobPost('t-again')
    const q = mine('t-again', job)
    expect(markThreadUnread(job)).toBe(false) // nothing but mine
    expect(listThreads().find((t) => t.postId === job)?.answered).toBe(false)
    answer('t-again', job)
    const q2 = mine('t-again', job)
    const last = answer('t-again', job)
    const thanks = mine('t-again', job)
    markThreadRead(job)
    const before = unreadThreadCount()

    expect(markThreadUnread(job)).toBe(true)
    expect(unreadReplies('t-again')).toBe(1)
    expect(unreadThreadCount()).toBe(before + 1)
    expect(listThreads().find((t) => t.postId === job)).toMatchObject({ unread: 1, answered: true })
    markThreadUnread(job, q)
    expect(unreadReplies('t-again')).toBe(2)
    markThreadUnread(job, q2)
    expect(unreadReplies('t-again')).toBe(1)

    markThreadRead(job)
    expect(markThreadUnread(job, thanks)).toBe(false) // no answer after it: still read
    expect(unreadReplies('t-again')).toBe(0)
    // A hidden answer isn't the latest one.
    db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(last)
    markThreadUnread(job)
    expect(unreadReplies('t-again')).toBe(1)
  })

  it('marking a channel read marks its threads read; a hidden post hides its answers', () => {
    vault({})
    const job = jobPost('t-markall')
    answer('t-markall', job)
    expect(unreadReplies('t-markall')).toBe(1)
    markThreadsRead('t-markall')
    expect(unreadReplies('t-markall')).toBe(0)
    answer('t-markall', job)
    expect(unreadReplies('t-markall')).toBe(1)
    db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(job)
    expect(unreadReplies('t-markall')).toBe(0)
    expect(threadRows(job)).toBeNull()
  })
})

describe('the Threads page', () => {
  it('lists threads with new answers first, then by latest reply; answers are not channel unread', () => {
    vault({})
    const a = jobPost('t-list')
    const b = jobPost('t-list')
    const quiet = jobPost('t-list') // no replies: not a thread yet
    db.prepare(`INSERT OR REPLACE INTO reads (channel_id, last_read_id) VALUES ('t-list', ?)`).run(quiet)
    const countBefore = unreadThreadCount()

    mine('t-list', a)
    answer('t-list', a)
    markThreadRead(a)
    mine('t-list', b, 'Newer question')
    expect(listThreads().filter((t) => t.channel.id === 't-list').map((t) => t.postId)).toEqual([b, a])

    // A new answer on the older thread puts it first, and counts as a thread with news.
    answer('t-list', a)
    const rows = listThreads().filter((t) => t.channel.id === 't-list')
    expect(rows.map((t) => [t.postId, t.unread, t.replies])).toEqual([
      [a, 1, 3],
      [b, 0, 1],
    ])
    expect(rows[0].last.body).toBe('An answer')
    expect(rows.some((t) => t.postId === quiet)).toBe(false)
    expect(unreadThreadCount()).toBe(countBefore + 1)
    // Catch up (posts only) has nothing for the channel.
    expect(unreadByChannel().find((c) => c.channel.id === 't-list')).toBeUndefined()

    markThreadRead(a)
    expect(unreadThreadCount()).toBe(countBefore)
  })

  it('leaves out muted channels from the count, and hidden posts from the list', () => {
    vault({})
    const job = jobPost('t-mute')
    answer('t-mute', job)
    const before = unreadThreadCount()
    db.prepare(`UPDATE channels SET muted = 1 WHERE id = 't-mute'`).run()
    expect(unreadThreadCount()).toBe(before - 1)
    db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(job)
    expect(listThreads().some((t) => t.postId === job)).toBe(false)
  })
})

describe('the thread note', () => {
  it('is made on the first reply next to the post’s note, and appended in order', () => {
    vault({})
    const job = jobPost('t-note')
    const noteId = db.prepare('SELECT note_id FROM messages WHERE id = ?').pluck().get(job) as string
    const threadNote = threadNoteOf(noteId)
    expect(threadNote).toMatch(/^Jobs\/[^/]+\/Threads\/day-\d+$/)
    expect(postNoteOfThreadNote(threadNote)).toBe(noteId)
    mine('t-note', job, 'First question')
    answer('t-note', job)
    const text = read(threadNote)!
    expect(text.startsWith(`Thread on [[${noteId}]]`)).toBe(true)
    expect(text.indexOf('First question')).toBeLessThan(text.indexOf('An answer'))
    expect(text).toMatch(/\*\*🙂 You\*\* · \d{4}-\d\d-\d\d \d\d:\d\d/)
  })

  it('a thread note is not a post in the channel', () => {
    vault({})
    const job = jobPost('t-notpost')
    mine('t-notpost', job)
    const posts = db.prepare(`SELECT COUNT(*) FROM messages WHERE channel_id = 't-notpost' AND thread_id IS NULL`).pluck().get()
    expect(posts).toBe(1)
  })
})

describe('a new version of the post', () => {
  it('keeps the thread, its read marker and its note', () => {
    vault({})
    const v1 = postMessage({ channel: 't-ver', body: '# v1', note: 'day', source: 's', version: '1', meta: { claudeSession: S1 } })
    mine('t-ver', v1)
    const a = answer('t-ver', v1)
    markThreadRead(v1, a)
    const v2 = postMessage({ channel: 't-ver', body: '# v2', note: 'day', source: 's', version: '2', meta: { claudeSession: S2 } })
    const t = threadRows(v2)!
    expect(t.replies).toHaveLength(2)
    expect(t.lastReadId).toBe(a)
    expect(unreadReplies('t-ver')).toBe(0)
    mine('t-ver', v2, 'After the update')
    expect(read(threadNoteOf(t.post.note_id!))).toContain('After the update')
  })

  it('an answer in progress goes with it', async () => {
    vault({})
    const v1 = postMessage({ channel: 't-ver-run', body: '# v1', note: 'day', source: 's2', version: '1', meta: { claudeSession: S1 } })
    const reply = mine('t-ver-run', v1)
    await startReply(reply)
    const v2 = postMessage({ channel: 't-ver-run', body: '# v2', note: 'day', source: 's2', version: '2', meta: { claudeSession: S1 } })
    expect(threadInfo([v2]).get(v2)!.answering).toMatchObject({ replyId: reply })
  })
})

describe('status from bin/bot-reply', () => {
  it('shows queued, running with steps, and goes on done', async () => {
    vault({})
    const job = jobPost('t-status')
    const reply = mine('t-status', job)
    await startReply(reply)
    expect(threadInfo([job]).get(job)!.answering).toMatchObject({ replyId: reply, state: 'queued' })
    applyStatus(checkStatus({ replyId: reply, state: 'running' }))
    applyStatus(checkStatus({ replyId: reply, state: 'step', text: '🔎 arsenal goals' }))
    expect(threadInfo([job]).get(job)!.answering).toMatchObject({ state: 'running', steps: ['🔎 arsenal goals'] })
    applyStatus(checkStatus({ replyId: reply, state: 'done' }))
    expect(threadInfo([job]).get(job)!.answering).toBeNull()
  })

  it('after a Nocha restart, a status brings the run back; unknown replies are refused', () => {
    vault({})
    const job = jobPost('t-restart')
    const reply = mine('t-restart', job)
    expect(applyStatus(checkStatus({ replyId: reply, state: 'running', unit: 'nocha-reply-x' }))).toBe(true)
    expect(threadInfo([job]).get(job)!.answering?.state).toBe('running')
    expect(applyStatus(checkStatus({ replyId: 99999999, state: 'running' }))).toBe(false)
    // A bot's message isn't a reply of mine.
    expect(applyStatus(checkStatus({ replyId: answer('t-restart', job), state: 'running' }))).toBe(false)
  })

  describe('a run that went silent', () => {
    afterEach(() => vi.useRealTimers())
    const tick = () => new Promise((r) => setImmediate(r))

    it('is checked with systemd without blocking: kept while its unit runs, forgotten once it’s gone', async () => {
      vault({})
      const job = jobPost('t-silent')
      const reply = mine('t-silent', job)
      vi.useFakeTimers({ toFake: ['Date'] })
      applyStatus(checkStatus({ replyId: reply, state: 'running', unit: 'nocha-reply-s' }))
      unit.asked = 0

      vi.setSystemTime(Date.now() + 61_000)
      unit.state = 'active'
      expect(threadInfo([job]).get(job)!.answering?.state).toBe('running')
      await tick()
      expect(unit.asked).toBe(1)
      expect(threadInfo([job]).get(job)!.answering?.state).toBe('running') // heard back: not asked again yet
      expect(unit.asked).toBe(1)

      vi.setSystemTime(Date.now() + 61_000)
      unit.state = 'inactive'
      expect(threadInfo([job]).get(job)!.answering?.state).toBe('running') // until systemd answers
      await tick()
      expect(threadInfo([job]).get(job)!.answering).toBeNull()
    })
  })

  it('refuses what isn’t a status', () => {
    expect(() => checkStatus({ replyId: 'x', state: 'running' })).toThrow()
    expect(() => checkStatus({ replyId: 1, state: 'rm -rf' })).toThrow()
    expect(checkStatus({ replyId: 1, state: 'step', text: 'x'.repeat(500) }).text).toHaveLength(200)
  })
})

describe('the agent’s mark on my message', () => {
  const markOf = (id: number) => agentMarks([id]).get(id)

  it('⏳, then 👀, then none once answered', async () => {
    vault({})
    const job = jobPost('t-mark')
    const reply = mine('t-mark', job)
    expect(markOf(reply)).toBeUndefined()
    await startReply(reply)
    expect(markOf(reply)).toBe('queued')
    applyStatus(checkStatus({ replyId: reply, state: 'running' }))
    expect(markOf(reply)).toBe('working')
    answer('t-mark', job, { replyTo: reply })
    applyStatus(checkStatus({ replyId: reply, state: 'done' }))
    expect(markOf(reply)).toBeUndefined()
    expect(markOf(job)).toBeUndefined() // not mine
  })

  it('✅ is kept, with the rest of the message’s meta; only with done', async () => {
    vault({})
    const job = jobPost('t-ack')
    const reply = mine('t-ack', job)
    applyStatus(checkStatus({ replyId: reply, state: 'failed', ack: true }))
    expect(markOf(reply)).toBeUndefined()
    applyStatus(checkStatus({ replyId: reply, state: 'done', ack: true }))
    expect(markOf(reply)).toBe('done')
    const q = postMessage({ channel: 't-ack-dm', body: 'Do it', author: 'me', meta: { agent: 'claude' } })
    applyStatus(checkStatus({ replyId: q, state: 'done', ack: true }))
    expect(markOf(q)).toBe('done')
    expect(JSON.parse(db.prepare('SELECT meta FROM messages WHERE id = ?').pluck().get(q) as string)).toEqual({ agent: 'claude', ack: true })
  })

  it('✋ until I write in the thread again', () => {
    vault({})
    const job = jobPost('t-needs')
    const reply = mine('t-needs', job)
    answer('t-needs', job, { replyTo: reply, needsMe: true })
    expect(markOf(reply)).toBe('needs-me')
    mine('t-needs', job, 'Yes')
    expect(markOf(reply)).toBeUndefined()
  })

  it('⚠️ when it failed, 👀 while tried again, none once answered', () => {
    vault({})
    const job = jobPost('t-fail')
    const reply = mine('t-fail', job)
    answer('t-fail', job, { failedReply: reply })
    expect(markOf(reply)).toBe('failed')
    applyStatus(checkStatus({ replyId: reply, state: 'running' }))
    expect(markOf(reply)).toBe('working')
    answer('t-fail', job, { replyTo: reply })
    applyStatus(checkStatus({ replyId: reply, state: 'done' }))
    expect(markOf(reply)).toBeUndefined()
  })
})

describe('status updates', () => {
  it('keep only units Nocha names', () => {
    expect(checkStatus({ replyId: 1, state: 'running', unit: 'nocha-reply-12-abc' }).unit).toBe('nocha-reply-12-abc')
    for (const unit of ['nocha.service', '--all', 'nocha-reply-x;y', 'NOCHA-REPLY-1'])
      expect(checkStatus({ replyId: 1, state: 'running', unit }).unit, unit).toBeUndefined()
  })
})
