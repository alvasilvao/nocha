// Threads: replies on a post, and the job's Claude answering them. Server only.
//
// - A thread is on a post: one post = one job run = one Claude conversation = one thread. Replies
//   are message rows with thread_id = the post (the index: thread view, unread, push), and Nocha
//   also appends each to a note next to the post's: Jobs/Football/Threads/2026-12-14.md for
//   Jobs/Football/2026-12-14.md (a subfolder of a channel's folder isn't a channel). Nocha only
//   appends to it; edits there don't come back.
// - Each thread has its own read marker (thread_reads). My replies never count as unread. New
//   answers show on the Threads page (its count in the sidebar), not as channel unread or in Catch
//   up: those are for posts. The app badge counts both.
// - Any post takes replies (a thread for my own notes on it). A reply of mine on a post from a
//   Claude run (meta.claudeSession), or on a post of mine a job replied under (threadNote, with
//   meta.job: daily-review under my daily note), also starts the reply command (nocha.toml's `reply`,
//   paths.server.ts): `start <unit> <max-seconds> <spec>`, then `stop` and `running` for that unit.
//   The default, bin/nocha-reply, runs bin/bot-reply as a process of its own (survives a Nocha restart,
//   with a time limit; Claude in it is confined: lib/claude_run.py). No reply command: no bot answers, only my own replies. Nocha writes
//   what it needs in state/replies/<id>.json and knows nothing about jobs; bot-reply resumes the
//   conversation and posts the answer with bin/post --thread. It reports progress to
//   /api/thread-status, kept here in memory (`runs`).
//
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { notify } from './bus.server'
import { ROOT, db, stmt } from './db.server'
import { readNotificationsAbout, readReplyNotifications, threadTarget } from './notifications.server'
import { replyCommand } from './paths.server'
import { storedAt } from './late.server'
import { asAuthor } from './note-changes.server'
import { NOTES_DIR, appendNote, isChannelFolder } from './notes.server'
import { hm, ymd } from '#/lib/dates'
import { errorText } from '#/lib/errors'

// Threads are looked up by their post (replies, unread answers, read markers); messages_channel
// starts with channel_id, so without this those scan the whole table. Made here, idempotently,
// rather than as a numbered migration in db.server.ts.
db.exec('CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id, id) WHERE thread_id IS NOT NULL')

// ── Thread notes ──────────────────────────────────────────────────────────────────────────────

const THREADS_FOLDER = 'Threads'

/** The thread note of a post's note: 'Jobs/Football/2026-12-14' → 'Jobs/Football/Threads/2026-12-14'. */
export function threadNoteOf(postNoteId: string) {
  const slash = postNoteId.lastIndexOf('/')
  return `${postNoteId.slice(0, slash)}/${THREADS_FOLDER}/${postNoteId.slice(slash + 1)}`
}

/** The post's note a thread note belongs to, or null if it isn't one. */
export function postNoteOfThreadNote(noteId: string) {
  const parts = noteId.split('/')
  if (parts.length < 3 || parts[parts.length - 2] !== THREADS_FOLDER) return null
  const folder = parts.slice(0, -2).join('/')
  return isChannelFolder(folder) ? `${folder}/${parts[parts.length - 1]}` : null
}

const stamp = (t: number) => `${ymd(new Date(t))} ${hm(new Date(t))}`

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
const replyRow = (id: number) =>
  stmt(
    'SELECT id, channel_id, thread_id, author, author_name, author_icon, body, created_at, meta FROM messages WHERE id = ?',
  ).get(id) as ReplyRow | undefined

/**
 * Appends a reply (or answer) to its thread's note, made on the first one. Posts without a note
 * (a plain message) have no thread note. Called by postMessage for every message in a thread;
 * never throws (the reply is stored either way).
 */
export function appendToThreadNote(messageId: number) {
  try {
    const m = replyRow(messageId)
    if (!m?.thread_id) return
    const postNote = stmt('SELECT note_id FROM messages WHERE id = ?', true).get(m.thread_id) as string | null | undefined
    if (!postNote) return
    const who = `${m.author_icon ? `${m.author_icon} ` : ''}${m.author_name}`
    // The thread's note gets the reply's author (me, or the job answering).
    asAuthor(m.author, m.author === 'me' ? 'nocha' : 'reply', () =>
      appendNote(threadNoteOf(postNote), `\n**${who}** · ${stamp(m.created_at)}\n\n${m.body.trim()}\n`, () => `Thread on [[${postNote}]]\n`),
    )
  } catch (e) {
    console.error('thread note:', e)
  }
}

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
  // Read to its end (no unread answer left): its reply notifications are read.
  const unread = stmt(`SELECT COUNT(*) FROM messages t WHERE t.thread_id = ? AND ${UNREAD_REPLY}`, true).get(threadId) as number
  if (unread === 0) readNotificationsAbout([threadTarget(threadId)])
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
  readReplyNotifications(channelId, Date.now(), before)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** A Claude session id: a UUID, nothing else. */
const isSessionId = (s: unknown): s is string => typeof s === 'string' && UUID.test(s)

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

/** A question of mine to an agent (in its DM, agent.server.ts): the post is its own first "reply". */
function isQuestion(post: { thread_id: number | null; author: string; meta: string | null }) {
  return post.thread_id === null && post.author === 'me' && metaOf(post.meta).agent === 'claude'
}

/**
 * A Claude run's reply in the thread, the newest (a bot's, with meta.claudeSession): a job that
 * posted under one of my posts (daily-review under my daily note, with threadNote), or an answer.
 */
function botReplyIn(postId: number) {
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
  postBody: string
  replies: number
  /** Whether anyone but me replied: only those can be unread. */
  answered: boolean
  lastAt: number
  last: { authorName: string; authorIcon: string | null; body: string }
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
      `SELECT p.id AS postId, p.body AS postBody, c.id AS channelId, c.name, c.icon,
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
    replies: number
    lastAt: number
    lastId: number
    unread: number
    answered: number
  }[]
  const lastOf = stmt('SELECT author_name, author_icon, body FROM messages WHERE id = ?')
  return rows.map((r) => {
    const l = lastOf.get(r.lastId) as { author_name: string; author_icon: string | null; body: string }
    return {
      postId: r.postId,
      channel: { id: r.channelId, name: r.name, icon: r.icon },
      postBody: r.postBody,
      replies: r.replies,
      answered: r.answered === 1,
      lastAt: r.lastAt,
      last: { authorName: l.author_name, authorIcon: l.author_icon, body: l.body },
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

// ── Answers: running bin/bot-reply ────────────────────────────────────────────────────────────

/** What a page shows while the bot answers. */
export type RunView = { replyId: number; state: 'queued' | 'running'; startedAt: number; steps: string[] }
type Run = RunView & { threadId: number; channelId: string; unit: string; updatedAt: number; checking?: boolean }

const g = globalThis as unknown as { __nochaRuns?: Map<number, Run> }
/** Answers in progress, by my reply's id. In memory: a Nocha restart forgets them, and the next
 *  status from bot-reply (or its answer) brings them back. */
const runs = (g.__nochaRuns ??= new Map())

/** A run for a reply whose unit is gone without a word (crashed, killed) is forgotten after this. */
const SILENT_MS = 60_000

/**
 * Asks the reply command (`running <unit>`), in the background, whether a silent run is still there.
 * Gone: the run is forgotten and its channel's pages refresh. Still there: asked again in SILENT_MS.
 */
function checkUnit(r: Run) {
  if (r.checking) return
  r.checking = true
  const asked = r.updatedAt
  const cmd = replyCommand()
  if (!cmd) return
  execFile(cmd, ['running', r.unit], { encoding: 'utf8', timeout: 3000 }, (_err, out) => {
    r.checking = false
    // It exits non-zero for anything but running (inactive, failed, unknown), so go by what it says.
    const state = String(out ?? '').trim()
    if (state === 'active' || state === 'activating') {
      r.updatedAt = Date.now()
      return
    }
    if (runs.get(r.replyId) !== r || r.updatedAt !== asked) return // a status came meanwhile
    runs.delete(r.replyId)
    notify(r.channelId)
  })
}

/** The thread's run in progress, if any (the newest). */
function runOf(threadId: number): RunView | null {
  let found: Run | null = null
  for (const r of runs.values()) {
    if (r.threadId !== threadId) continue
    // Nothing heard for a while: check the unit is still there (shown as running until we know).
    if (Date.now() - r.updatedAt > SILENT_MS && r.unit) checkUnit(r)
    if (!found || r.replyId > found.replyId) found = r
  }
  return found && { replyId: found.replyId, state: found.state, startedAt: found.startedAt, steps: found.steps }
}

/** The agent's mark on a message of mine (shown as an emoji under it, components/AgentMark.tsx). */
export type AgentMark = 'queued' | 'working' | 'done' | 'needs-me' | 'failed'

/**
 * The marks on these messages of mine, one each at most: waiting for a slot, being answered, done with
 * nothing to say (kept in its meta.ack: there's no answer to tell from), its answer waits for me
 * (meta.needsMe, until I write in the thread again), or it couldn't be answered. Answered: none.
 */
export function agentMarks(ids: number[]): Map<number, AgentMark> {
  const out = new Map<number, AgentMark>()
  if (!ids.length) return out
  const marks = ids.map(() => '?').join(',')
  const mine = db
    .prepare(`SELECT id, thread_id, meta FROM messages WHERE id IN (${marks}) AND author = 'me'`)
    .all(...ids) as { id: number; thread_id: number | null; meta: string | null }[]
  if (!mine.length) return out
  const threads = [...new Set(mine.map((m) => m.thread_id ?? m.id))]
  const rows = db
    .prepare(
      `SELECT id, thread_id, author, meta FROM messages
       WHERE thread_id IN (${threads.map(() => '?').join(',')}) AND hidden_at IS NULL ORDER BY id`,
    )
    .all(...threads) as { id: number; thread_id: number; author: string; meta: string | null }[]
  const waiting = new Map<number, number>() // thread → my message whose answer waits for me
  const failed = new Set<number>()
  for (const r of rows) {
    if (r.author === 'me') {
      waiting.delete(r.thread_id)
      continue
    }
    const meta = metaOf(r.meta)
    if (typeof meta.failedReply === 'number') failed.add(meta.failedReply)
    if (typeof meta.replyTo === 'number') {
      failed.delete(meta.replyTo)
      if (meta.needsMe === true) waiting.set(r.thread_id, meta.replyTo)
      else waiting.delete(r.thread_id)
    }
  }
  for (const m of mine) {
    const run = runs.get(m.id)
    if (run) out.set(m.id, run.state === 'queued' ? 'queued' : 'working')
    else if (failed.has(m.id)) out.set(m.id, 'failed')
    else if (waiting.get(m.thread_id ?? m.id) === m.id) out.set(m.id, 'needs-me')
    else if (metaOf(m.meta).ack === true) out.set(m.id, 'done')
  }
  return out
}

export const replyRunning = (replyId: number) => runs.has(replyId)

/** A new version of a post replaced it (messages.server.ts): its answers in progress go with it. */
export function moveRuns(oldId: number, newId: number) {
  for (const r of runs.values()) if (r.threadId === oldId) r.threadId = newId
}

type Launcher = (unit: string, specFile: string, opts?: { maxSec?: number }) => Promise<void>
/** How long an answer may take, waiting included (bin/bot-reply fits in it): Claude's research takes longer. */
const MAX_SEC = 1200
const AGENT_MAX_SEC = 1800
let launcher: Launcher = (unit, specFile, opts = {}) =>
  new Promise((resolve, reject) => {
    const cmd = replyCommand()
    if (!cmd) return reject(new Error('No reply command (nocha.toml’s reply)'))
    execFile(
      cmd,
      ['start', unit, String(opts.maxSec ?? MAX_SEC), specFile],
      {
        timeout: 10_000,
        // Answers go back to this Nocha (another port when trying a build), and Claude in Nocha works
        // in this Nocha's notes (a copy, when trying a build).
        env: { ...process.env, NOCHA_URL: `http://127.0.0.1:${process.env.PORT || 8787}`, NOTES_DIR },
      },
      (err) => (err ? reject(err) : resolve()),
    )
  })
/** Tests: replaces the reply command's start. */
export const setLauncher = (l: Launcher) => (launcher = l)

export const REPLIES_DIR = () => path.join(ROOT, 'state', 'replies')

/**
 * Starts the bot's answer to my reply `replyId` (on a post that takes replies). Writes the spec
 * bin/bot-reply reads and starts it. Throws if it can't be started.
 */
export async function startReply(replyId: number) {
  const reply = replyRow(replyId)
  if (!reply || reply.author !== 'me') throw new Error('Not a reply of mine')
  // A question to Claude is answered in its own thread: it's both the post and what's answered.
  const question = reply.thread_id === null
  if (question && !isQuestion(reply)) throw new Error('Not a reply of mine')
  const post = threadRows(question ? reply.id : reply.thread_id!)
  if (!post?.botAnswers) throw new Error('No bot answers on this post')
  if (runs.has(replyId)) return

  // The conversation to continue: the latest answer's, else the post's (its job run). Only a UUID:
  // meta comes from any poster, and this ends up in a file lookup and claude's --resume.
  const meta = metaOf(post.post.meta)
  // Answered by the agent (in the vault, with its rules) only when it's my question: meta.agent on
  // anyone else's post (any poster sets meta) doesn't choose the runner.
  const asked = isQuestion(post.post)
  const lastSession = [...post.replies]
    .reverse()
    .map((r) => (r.author !== 'me' ? metaOf(r.meta).claudeSession : undefined))
    .find((s): s is string => isSessionId(s))
  // A job that replied under my post (threadNote) says which job it is in its reply's meta.
  const replyJob = botReplyIn(post.post.id)
    .map((m) => m.job)
    .find((j): j is string => typeof j === 'string')
  const spec = {
    replyId,
    channel: post.post.channel_id,
    threadId: post.post.id,
    // The job's folder: the post says (job-session's meta.job), or a job's reply under my post, else
    // the channel is the job. For a
    // question to Claude: the agent, which bin/bot-reply runs in the notes vault.
    job:
      asked
        ? 'claude'
        : typeof meta.job === 'string'
          ? meta.job
          : (replyJob ?? post.post.channel_id),
    agent: asked ? 'claude' : undefined,
    // A DM's agent: who it is, its instructions, jobs and latest posts (dm.server.ts).
    dmContext: asked ? await import('./dm.server').then((m) => m.dmContext(post.post.channel_id)).catch(() => '') : undefined,
    // Its own folder in the vault (DMs/Tutor): it may write there, within the vault's rules.
    dmFolder: asked
      ? ((stmt('SELECT folder FROM channels WHERE id = ?').get(post.post.channel_id) as { folder: string | null } | undefined)
          ?.folder ?? null)
      : undefined,
    question,
    session: lastSession ?? (isSessionId(meta.claudeSession) ? meta.claudeSession : null),
    text: reply.body,
    // For a fresh conversation when that one is gone (Claude keeps them ~30 days).
    post: { body: post.post.body, createdAt: post.post.created_at, noteId: post.post.note_id },
    // So far in this thread, also for a fresh conversation.
    history: post.replies
      .filter((r) => r.id < replyId)
      .map((r) => ({ who: r.author === 'me' ? 'me' : 'bot', text: r.body })),
  }
  fs.mkdirSync(REPLIES_DIR(), { recursive: true })
  // A Stop marker left from an earlier try mustn't make this one end quietly.
  fs.rmSync(path.join(REPLIES_DIR(), `${replyId}.stopped`), { force: true })
  const specFile = path.join(REPLIES_DIR(), `${replyId}.json`)
  fs.writeFileSync(specFile, JSON.stringify(spec, null, 2), { mode: 0o600 })

  const unit = `nocha-reply-${replyId}-${Date.now().toString(36)}`
  const now = Date.now()
  runs.set(replyId, {
    replyId,
    threadId: post.post.id,
    channelId: post.post.channel_id,
    unit,
    state: 'queued',
    startedAt: now,
    updatedAt: now,
    steps: [],
  })
  try {
    await launcher(unit, specFile, { maxSec: meta.agent === 'claude' ? AGENT_MAX_SEC : MAX_SEC })
  } catch (e) {
    runs.delete(replyId)
    throw new Error(`Couldn’t start the answer: ${errorText(e)}`, { cause: e })
  } finally {
    notify(post.post.channel_id)
  }
}

/** Stops an answer in progress. */
export function stopReply(replyId: number) {
  const run = runs.get(replyId)
  if (!run) return false
  runs.delete(replyId)
  // So bin/bot-reply ends quietly (no "✗ Couldn't answer", no notification): I asked for it.
  try {
    fs.writeFileSync(path.join(REPLIES_DIR(), `${replyId}.stopped`), '')
  } catch {}
  const cmd = replyCommand()
  if (cmd) execFile(cmd, ['stop', run.unit], { timeout: 10_000 }, () => {})
  notify(run.channelId)
  return true
}

type StatusUpdate = { replyId: number; state: 'queued' | 'running' | 'step' | 'done' | 'failed'; text?: string; unit?: string; ack?: boolean }

/** A reply's run name, as startReply names it (bin/nocha-reply's <unit>). */
const UNIT = /^nocha-reply-[a-z0-9-]{1,80}$/

/** Checks a status update from bin/bot-reply. */
export function checkStatus(raw: unknown): StatusUpdate {
  const r = (raw ?? {}) as Record<string, unknown>
  const replyId = Number(r.replyId)
  const state = String(r.state)
  if (!Number.isSafeInteger(replyId) || replyId <= 0) throw new Error('replyId must be a message id')
  if (!['queued', 'running', 'step', 'done', 'failed'].includes(state)) throw new Error('unknown state')
  return {
    replyId,
    state: state as StatusUpdate['state'],
    text: r.text === undefined ? undefined : String(r.text).slice(0, 200),
    // Only a name startReply makes (it's handed to the reply command's stop): another is dropped.
    unit: typeof r.unit === 'string' && UNIT.test(r.unit) ? r.unit : undefined,
    // Done with nothing to say: ✅ on my message is the answer.
    ack: state === 'done' && r.ack === true ? true : undefined,
  }
}

/** A status update from bin/bot-reply. Returns false for a reply that isn't one of mine in a thread. */
export function applyStatus(u: StatusUpdate) {
  const reply = replyRow(u.replyId)
  if (!reply || reply.author !== 'me') return false
  // A question to Claude is answered in its own thread (startReply).
  const threadId = reply.thread_id ?? (isQuestion(reply) ? reply.id : null)
  if (threadId === null) return false
  let run = runs.get(u.replyId)
  if (u.state === 'done' || u.state === 'failed') {
    if (u.ack) stmt(`UPDATE messages SET meta = json_set(COALESCE(meta, '{}'), '$.ack', json('true')) WHERE id = ?`).run(u.replyId)
    runs.delete(u.replyId)
    notify(reply.channel_id)
    return true
  }
  if (!run) {
    // Nocha restarted while it ran: take it up again.
    run = {
      replyId: u.replyId,
      threadId,
      channelId: reply.channel_id,
      unit: u.unit ?? '',
      state: 'queued',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      steps: [],
    }
    runs.set(u.replyId, run)
  }
  if (u.unit) run.unit = u.unit
  run.updatedAt = Date.now()
  // A step means it's running (also when Nocha restarted after its "running").
  if ((u.state === 'running' || u.state === 'step') && run.state !== 'running') {
    run.state = 'running'
    run.startedAt = Date.now()
  }
  if (u.state === 'step' && u.text) run.steps = [...run.steps, u.text].slice(-5)
  notify(reply.channel_id)
  return true
}

/** Tests: forget every run. */
export const clearRuns = () => runs.clear()
