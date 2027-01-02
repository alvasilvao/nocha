// Threads: replies on a post, what's unread in them, and who answers. Server only.
//
// - A thread is on a post: one post = one job run = one Claude conversation = one thread. Replies
//   are message rows with thread_id = the post (the index: thread view, unread, push), and Nocha
//   also appends each to a note next to the post's (thread-notes.server.ts).
// - Each thread has its own read marker (thread_reads). My replies never count as unread. New
//   answers show on the Threads & DMs page (its count in the sidebar; a DM's agent has a dot on its
//   row too), not as channel unread or in Catch up: those are for posts. The app badge counts both.
// - Any post takes replies (a thread for my own notes on it). A reply of mine on a post from a
//   Claude run (meta.claudeSession), or on a post of mine a job replied under (threadNote, with
//   meta.job: daily-review under my daily note), is also answered by it (answers.server.ts).
// - As pages show them: thread-view.server.ts. What I do in one: thread-actions.server.ts.
import { DM_CHANNEL } from '#/lib/dm'
import { runOf } from './answer-runs.server'
import type { RunView } from './answer-runs.server'
import { db, stmt } from './db.server'
import { storedAt } from './late.server'
import { replyCommand } from './paths.server'
import { postTitle } from './post-title.server'

// Threads are looked up by their post (replies, unread answers, read markers); messages_channel
// starts with channel_id, so without this those scan the whole table. Made here, idempotently,
// rather than as a numbered migration in db.server.ts.
db.exec('CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id, id) WHERE thread_id IS NOT NULL')

type ReplyRow = {
  id: number
  channel_id: string
  thread_id: number | null
  author: string
  author_name: string
  author_icon: string | null
  body: string
  created_at: number
  meta: string | null
}
/** A message as a reply, by its id. */
export const replyRow = (id: number) =>
  stmt(
    'SELECT id, channel_id, thread_id, author, author_name, author_icon, body, created_at, meta FROM messages WHERE id = ?',
  ).get(id) as ReplyRow | undefined

// ── Reading and unread ────────────────────────────────────────────────────────────────────────

/**
 * SQL: is reply `t` unread? Not mine, not hidden, its post not hidden, newer than the thread's read
 * marker. For counting unread answers per channel (sidebar, app badge).
 */
export const UNREAD_REPLY = `t.thread_id IS NOT NULL AND t.author != 'me' AND t.hidden_at IS NULL
  AND t.id > COALESCE((SELECT last_read_id FROM thread_reads WHERE thread_id = t.thread_id), 0)
  AND EXISTS (SELECT 1 FROM messages p WHERE p.id = t.thread_id AND p.hidden_at IS NULL)`

/** Everything in a thread up to `upTo` (default: all of it) read. */
export function markThreadRead(threadId: number, upTo?: number) {
  const last =
    upTo ?? ((stmt('SELECT MAX(id) FROM messages WHERE thread_id = ?', true).get(threadId) as number | null) ?? 0)
  stmt(
    `INSERT INTO thread_reads (thread_id, last_read_id) VALUES (?, ?)
     ON CONFLICT(thread_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`,
  ).run(threadId, last)
}

/**
 * A thread unread again: its answers from `from` on, or its latest one. A thread with no answer
 * there (only mine) stays as it is: mine are never unread. Returns whether it's unread now.
 */
export function markThreadUnread(threadId: number, from?: number) {
  const answer = stmt(
    `SELECT ${from === undefined ? 'MAX' : 'MIN'}(id) FROM messages
     WHERE thread_id = ? AND author != 'me' AND hidden_at IS NULL AND id >= ?`,
    true,
  ).get(threadId, from ?? 0) as number | null
  if (answer === null) return false
  stmt(
    `INSERT INTO thread_reads (thread_id, last_read_id) VALUES (?, ?)
     ON CONFLICT(thread_id) DO UPDATE SET last_read_id = excluded.last_read_id`,
  ).run(threadId, answer - 1)
  return true
}

/** A thread's newest reply stored up to `before` (a Mark read sent late), 0 if none. */
export const latestReplyId = (threadId: number, before: number) =>
  (stmt(`SELECT MAX(id) FROM messages m WHERE thread_id = ? AND ${storedAt()} <= ?`, true).get(threadId, before) as number | null) ?? 0

/**
 * Every thread in a channel (or all channels) read: "Mark read" on a channel, "Mark all read".
 * `before`: only replies up to then (a Mark all read sent late: answers since stay unread).
 */
export function markThreadsRead(channelId?: string, before?: number) {
  db.prepare(
    `INSERT INTO thread_reads (thread_id, last_read_id)
       SELECT thread_id, MAX(id) FROM messages m WHERE thread_id IS NOT NULL ${channelId ? 'AND channel_id = ?' : ''}
         ${before !== undefined ? `AND ${storedAt()} <= ?` : ''}
       GROUP BY thread_id
     ON CONFLICT(thread_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`,
  ).run(...(channelId ? [channelId] : []), ...(before !== undefined ? [before] : []))
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** A Claude session id: a UUID, nothing else. */
export const isSessionId = (s: unknown): s is string => typeof s === 'string' && UUID.test(s)

/** A message's extra data (meta), {} if it has none. */
export const metaOf = (meta: string | null): Record<string, unknown> => {
  try {
    return meta ? JSON.parse(meta) : {}
  } catch {
    return {}
  }
}

/** Whether a message takes replies: any post (a top-level message), mine too. */
export function canReply(post: { thread_id: number | null }) {
  return post.thread_id === null
}

export type PlanAction = 'Create project' | 'Create job' | 'Use script' | 'Remove script'

/** A question of mine to an agent (in its DM, agent.server.ts): the post is its own first "reply". */
export function isQuestion(post: { thread_id: number | null; author: string; meta: string | null }) {
  return post.thread_id === null && post.author === 'me' && metaOf(post.meta).agent === 'claude'
}

/** What my yes to a plan does, as its button and my reply say it. */
export function planAction(row: { meta: string | null }): PlanAction | null {
  const meta = metaOf(row.meta)
  if (meta.projectProposal) return 'Create project'
  const script = meta.scriptPlan as { do?: unknown; remove?: unknown } | undefined
  if (!script || typeof script !== 'object') return null
  return script.do === 'propose-job' ? 'Create job' : script.remove === true ? 'Remove script' : 'Use script'
}

/** The plan waiting for my yes, with nothing said since: a project's or a job's script's, in Nocha's answer to my last message
 *  in its DM; or a script's for its own job, in a job's answer in its thread. */
export function planWaiting<R extends { author: string; meta: string | null; id: number }>(t: { post: { id: number; channel_id: string; thread_id: number | null; author: string; meta: string | null }; replies: R[] }) {
  const last = t.replies.at(-1)
  if (!last) return null
  const meta = metaOf(last.meta)
  if (meta.mention || meta.replyTo !== (t.replies.at(-2) ?? t.post).id || !planAction(last)) return null
  if (t.post.channel_id === DM_CHANNEL && isQuestion(t.post) && last.author === DM_CHANNEL) return last
  const script = meta.scriptPlan as { do?: unknown; job?: unknown } | undefined
  return !meta.projectProposal && script?.do === 'propose-script' && script.job === last.author && last.author !== 'me' ? last : null
}

/**
 * A Claude run's reply in the thread, the newest (a bot's, with meta.claudeSession): a job that
 * posted under one of my posts (daily-review under my daily note, with threadNote), or an answer.
 */
export function botReplyIn(postId: number) {
  const rows = stmt(
    `SELECT meta FROM messages WHERE thread_id = ? AND author != 'me' AND hidden_at IS NULL
       AND json_extract(meta, '$.claudeSession') IS NOT NULL ORDER BY id DESC`,
  ).all(postId) as { meta: string }[]
  return rows.map((r) => metaOf(r.meta)).filter((m) => isSessionId(m.claudeSession))
}

/**
 * Whether the bot answers replies on a post: a post from a Claude run (meta.claudeSession), not
 * mine; a post of mine a Claude run replied under (a job's reply with meta.job); or a question of
 * mine to Claude.
 */
export function botAnswers(post: { id: number; thread_id: number | null; author: string; meta: string | null }) {
  if (!replyCommand()) return false // no runner: my replies are only mine
  if (isQuestion(post)) return true
  if (post.thread_id !== null) return false
  if (post.author !== 'me' && isSessionId(metaOf(post.meta).claudeSession)) return true
  return botReplyIn(post.id).some((m) => typeof m.job === 'string')
}

export type ThreadInfo = {
  canReply: boolean
  botAnswers: boolean
  question: boolean // my question to an agent (in its DM)
  replies: number
  lastAt: number | null
  unread: number
  answering: RunView | null
}

/** For the posts on a page: whether they take replies, how many there are, unread, answering. */
export function threadInfo(postIds: number[]): Map<number, ThreadInfo> {
  const out = new Map<number, ThreadInfo>()
  if (!postIds.length) return out
  const marks = postIds.map(() => '?').join(',')
  const posts = db
    .prepare(`SELECT id, thread_id, author, meta FROM messages WHERE id IN (${marks})`)
    .all(...postIds) as { id: number; thread_id: number | null; author: string; meta: string | null }[]
  const counts = new Map(
    (
      db
        .prepare(
          `SELECT t.thread_id AS id, COUNT(*) AS replies, MAX(t.created_at) AS lastAt,
             SUM(CASE WHEN ${UNREAD_REPLY} THEN 1 ELSE 0 END) AS unread
           FROM messages t WHERE t.thread_id IN (${marks}) AND t.hidden_at IS NULL GROUP BY t.thread_id`,
        )
        .all(...postIds) as { id: number; replies: number; lastAt: number; unread: number }[]
    ).map((r) => [r.id, r]),
  )
  for (const p of posts) {
    const c = counts.get(p.id)
    out.set(p.id, {
      canReply: canReply(p),
      botAnswers: botAnswers(p),
      question: isQuestion(p),
      replies: c?.replies ?? 0,
      lastAt: c?.lastAt ?? null,
      unread: c?.unread ?? 0,
      answering: runOf(p.id),
    })
  }
  return out
}

/**
 * Threads with new answers, in channels that aren't muted (as push): the Threads row's count in
 * the sidebar. Thread answers count here, not in their channel or Catch up.
 */
export const unreadThreadCount = () =>
  stmt(
    `SELECT COUNT(DISTINCT t.thread_id) FROM messages t JOIN channels c ON c.id = t.channel_id
     WHERE c.muted = 0 AND ${UNREAD_REPLY}`,
    true,
  ).get() as number

type ThreadListRow = {
  postId: number
  channel: { id: string; name: string; icon: string }
  title: string // postTitle
  replies: number
  /** Whether anyone but me replied: only those can be unread. */
  answered: boolean
  lastAt: number
  last: { authorName: string; mine: boolean; authorIcon: string | null; body: string }
  unread: number
  answering: RunView | null
}

/**
 * Every thread with at least one reply, for the Threads page: those with new answers first, then
 * by latest reply. Hidden posts and replies are left out.
 */
export function listThreads(limit = 200): ThreadListRow[] {
  const rows = db
    .prepare(
      `SELECT p.id AS postId, p.body AS postBody, c.id AS channelId, c.name, c.icon, c.label,
         COUNT(*) AS replies, MAX(t.created_at) AS lastAt, MAX(t.id) AS lastId,
         SUM(CASE WHEN ${UNREAD_REPLY} THEN 1 ELSE 0 END) AS unread, MAX(t.author != 'me') AS answered
       FROM messages t JOIN messages p ON p.id = t.thread_id JOIN channels c ON c.id = p.channel_id
       WHERE t.thread_id IS NOT NULL AND t.hidden_at IS NULL AND p.hidden_at IS NULL
       GROUP BY p.id
       ORDER BY (unread > 0) DESC, lastId DESC
       LIMIT ?`,
    )
    .all(limit) as {
    postId: number
    postBody: string
    channelId: string
    name: string
    icon: string
    label: string
    replies: number
    lastAt: number
    lastId: number
    unread: number
    answered: number
  }[]
  const lastOf = stmt('SELECT author, author_name, author_icon, body FROM messages WHERE id = ?')
  return rows.map((r) => {
    const l = lastOf.get(r.lastId) as { author: string; author_name: string; author_icon: string | null; body: string }
    return {
      postId: r.postId,
      channel: { id: r.channelId, name: r.name, icon: r.icon },
      title: postTitle(r.postBody, r),
      replies: r.replies,
      answered: r.answered === 1,
      lastAt: r.lastAt,
      last: { authorName: l.author_name, mine: l.author === 'me', authorIcon: l.author_icon, body: l.body },
      unread: r.unread,
      answering: runOf(r.postId),
    }
  })
}

export type ThreadRow = ReplyRow & { note_id: string | null; hidden_at: number | null; source_version: string | null }

/** A thread: its post and replies (oldest first), and the read marker before this visit. */
export function threadRows(postId: number) {
  const post = stmt(
    `SELECT id, channel_id, thread_id, author, author_name, author_icon, body, created_at, meta, note_id, hidden_at,
       source_version FROM messages WHERE id = ?`,
  ).get(postId) as ThreadRow | undefined
  if (!post || post.thread_id !== null || post.hidden_at !== null) return null
  const replies = stmt(
    `SELECT id, channel_id, thread_id, author, author_name, author_icon, body, created_at, meta, note_id, hidden_at,
       source_version FROM messages WHERE thread_id = ? AND hidden_at IS NULL ORDER BY id`,
  ).all(postId) as ThreadRow[]
  const lastReadId = (stmt('SELECT last_read_id FROM thread_reads WHERE thread_id = ?', true).get(postId) as number | undefined) ?? 0
  return { post, replies, lastReadId, canReply: canReply(post), botAnswers: botAnswers(post) }
}
