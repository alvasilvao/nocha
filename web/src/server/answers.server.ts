// The bot answering my replies in a thread (threads.server.ts says which it answers). Server only.
//
// A reply of mine starts the reply command (nocha.toml's `reply`, paths.server.ts):
// `start <unit> <max-seconds> <spec>`, then `stop` and `running` for that unit. The default,
// bin/nocha-reply, runs bin/bot-reply as a process of its own (survives a Nocha restart, with a time
// limit; Claude in it is confined: lib/claude_run.py). No reply command: no bot answers, only my own
// replies. Nocha writes what it needs in state/replies/<id>.json and knows nothing about jobs;
// bot-reply resumes the conversation and posts the answer with bin/post --thread. It reports progress
// to /api/thread-status, kept in memory (answer-runs.server.ts).
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { runs } from './answer-runs.server'
import { notify } from './bus.server'
import { agentLabel, defaultAgent, mentionOf } from './mentions.server'
import { ROOT, db, stmt } from './db.server'
import { NOTES_DIR } from './notes.server'
import { referencedProjects } from './places.server'
import { replyCommand } from './paths.server'
import { botReplyIn, isQuestion, isSessionId, metaOf, replyRow, threadRows } from './threads.server'
import { dmChannelOf } from '#/lib/dm'
import { errorText } from '#/lib/errors'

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
  // An agent I named with @, or the default one, answers this one, on any post.
  const mention = question ? null : mentionOf(reply.meta)
  if (!post || (!post.botAnswers && !mention)) throw new Error('No bot answers on this post')
  if (runs.has(replyId)) return

  // The conversation to continue: the latest answer's, else the post's (its job run). Only a UUID:
  // meta comes from any poster, and this ends up in a file lookup and claude's --resume.
  const meta = metaOf(post.post.meta)
  // Answered by the agent (in the vault, with its rules) only when it's my question: meta.agent on
  // anyone else's post (any poster sets meta) doesn't choose the runner.
  const asked = isQuestion(post.post)
  const byAgent = asked || mention !== null
  // Not started when who the agent is can't be read: it would answer as Nocha (bin/bot-reply), with this one's access.
  const context = byAgent
    ? await import('./dm.server').then((m) => m.dmContext(mention ? dmChannelOf(mention) : post.post.channel_id, !!mention))
    : undefined
  if (mention && !context) throw new Error(`${agentLabel(mention)} can’t answer: there’s no such agent now`)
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
      byAgent
        ? 'claude'
        : typeof meta.job === 'string'
          ? meta.job
          : (replyJob ?? post.post.channel_id),
    agent: byAgent ? 'claude' : undefined,
    // Asked with @: that agent, reading only, from a new conversation.
    mention: mention ?? undefined,
    // It answers my replies here anyway, without the @.
    byDefault: mention && defaultAgent(post)?.id === mention ? true : undefined,
    // A DM's agent: who it is, its instructions, jobs and latest posts (dm.server.ts).
    dmContext: context,
    // Its own folder in the vault (DMs/Tutor): it may write there, within the vault's rules.
    dmFolder: asked && !mention
      ? ((stmt('SELECT folder FROM channels WHERE id = ?').get(post.post.channel_id) as { folder: string | null } | undefined)
          ?.folder ?? null)
      : undefined,
    question,
    session: mention ? null : (lastSession ?? (isSessionId(meta.claudeSession) ? meta.claudeSession : null)),
    text: reply.body,
    projects: referencedProjects(reply.body),
    // For a fresh conversation when that one is gone (Claude keeps them ~30 days).
    post: {
      body: post.post.body,
      createdAt: post.post.created_at,
      noteId: post.post.note_id,
      name: post.post.author === 'me' ? undefined : post.post.author_name,
    },
    // So far in this thread, also for a fresh conversation, and what was said with an agent asked with @
    // (mention: who), which the conversation that made the post hasn't seen.
    history: post.replies
      .filter((r) => r.id < replyId)
      .map((r) => {
        const to = mentionOf(r.meta)
        return {
          who: r.author === 'me' ? 'me' : 'bot',
          text: r.body,
          name: r.author === 'me' ? undefined : r.author_name,
          projectResult: metaOf(r.meta).projectResult === true || undefined,
          mention: to ? agentLabel(to) : undefined,
        }
      }),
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
    who: mention ? agentLabel(mention) : undefined,
  })
  try {
    await launcher(unit, specFile, { maxSec: byAgent ? AGENT_MAX_SEC : MAX_SEC })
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

type StatusUpdate = { replyId: number; state: 'queued' | 'running' | 'step' | 'done' | 'failed'; text?: string; unit?: string; ack?: boolean; agentsChanged?: boolean }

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
    agentsChanged: state === 'done' && r.agentsChanged === true ? true : undefined,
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
    // It made or changed agents or jobs: their DMs, names and icons now, not at the next sync.
    if (u.agentsChanged)
      void import('#/server/agents.server').then((m) => m.syncAgentAuthors()).then(() => notify(reply.channel_id)).catch((e) => console.error('Agents after a DM:', e))
    return true
  }
  if (!run) {
    // Nocha restarted while it ran: take it up again.
    const mention = mentionOf(reply.meta)
    run = {
      replyId: u.replyId,
      threadId,
      channelId: reply.channel_id,
      unit: u.unit ?? '',
      state: 'queued',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      steps: [],
      who: mention ? agentLabel(mention) : undefined,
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
