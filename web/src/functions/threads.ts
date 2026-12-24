// Server functions for threads: read one, reply (which starts the bot's answer), mark read, stop
// an answer, try again. Logic in server/threads.server.ts.
import { createServerFn } from '@tanstack/react-start'
import { notify } from '#/server/bus.server'
import { stmt } from '#/server/db.server'
import type { DraftRow } from '#/server/drafts.server'
import type { RemovedDraft } from '#/server/drafts.server'
import { allDrafts, clearDraft, draftOf, listDrafts, removeDrafts, restoreDrafts, saveDraft } from '#/server/drafts.server'
import { postMessage } from '#/server/messages.server'
import { postTarget, readNotificationsAbout } from '#/server/notifications.server'
import { lateCutoff } from '#/server/late.server'
import { currentMessageId } from '#/server/todos.server'
import type { RunView } from '#/server/threads.server'
import {
  latestReplyId,
  listThreads,
  markThreadRead,
  markThreadUnread,
  markThreadsRead,
  replyRunning,
  startReply,
  stopReply,
  agentMarks,
  threadInfo,
  threadRows,
} from '#/server/threads.server'
import type { Message } from '#/functions/messages'
import { preview } from '#/server/markdown.server'
import { savedState, shortWhen, toMessage } from '#/server/message-view.server'
import { errorText } from '#/lib/errors'

/** The longest reply I can send (a quote and a few paragraphs is ~1 KB). */
const MAX_REPLY = 20_000

type ThreadMessage = Message & {
  /** A bot's "✗ Couldn't answer" to my reply with this id: Try again reruns it. */
  failedReply: number | null
}

export type ThreadPage = {
  channel: { id: string; name: string; icon: string }
  post: Message
  replies: ThreadMessage[]
  /** The thread's read marker before this visit (where "New" goes). */
  lastReadId: number
  canReply: boolean
  /** The bot answers my replies (a post from a Claude run); else the thread is my notes on it. */
  botAnswers: boolean
  answering: RunView | null
  /** My last reply, when nothing answered it and nothing is answering it (stopped, crashed). */
  unanswered: number | null
  /** The reply I've typed and not sent (from any device), or null. */
  draft: string | null
}

/** One row of the Threads page. */
export type ThreadSummary = {
  postId: number
  channel: { id: string; name: string; icon: string }
  title: string // the post's title (its first heading or line)
  replies: number
  when: string // the latest reply's
  last: { who: string; text: string } // the latest reply, one line
  unread: number
  /** Whether anyone but me replied: only those can be marked unread. */
  answered: boolean
  answering: RunView | null
  /** A reply I've typed and not sent. */
  hasDraft: boolean
}

/** The Threads page: every thread, those with new answers first, then by latest reply. */
export const getThreads = createServerFn({ method: 'GET' }).handler(async (): Promise<ThreadSummary[]> => {
  const drafts = allDrafts()
  return listThreads().map((t) => ({
    postId: t.postId,
    channel: t.channel,
    title: preview(t.postBody) || 'A post',
    replies: t.replies,
    when: shortWhen(t.lastAt),
    last: {
      who: t.last.authorName,
      text: preview(t.last.body),
    },
    unread: t.unread,
    answered: t.answered,
    answering: t.answering,
    hasDraft: drafts.has(t.postId),
  }))
})

/** One row of the Drafts page. */
export type DraftSummary = {
  postId: number
  channel: DraftRow['channel']
  title: string // the post's title (its first heading or line)
  when: string // last typed
  text: string // the draft, one line
}

/** The Drafts page: every reply typed and not sent, the latest first. */
export const getDrafts = createServerFn({ method: 'GET' }).handler(async (): Promise<DraftSummary[]> =>
  listDrafts().map((d) => ({
    postId: d.postId,
    channel: d.channel,
    title: preview(d.postBody) || 'A post',
    when: shortWhen(d.updatedAt),
    text: preview(d.body),
  })),
)

/** Saves the reply being typed in a thread (empty removes it). */
export const saveThreadDraft = createServerFn({ method: 'POST' })
  .validator((d: { postId: number; text: string }) => ({ postId: Number(d.postId), text: String(d.text ?? '') }))
  .handler(async ({ data }) => ({ postId: saveDraft(data.postId, data.text) }))

/** Every thread read: "Mark all read" on the Threads page. `at`: sent late, answers since stay unread. */
export const markAllThreadsRead = createServerFn({ method: 'POST' })
  .validator((d: { at?: number } | undefined) => ({ before: lateCutoff(d?.at) }))
  .handler(async ({ data }) => {
    markThreadsRead(undefined, data.before)
    return { ok: true }
  })

/**
 * One thread read, or unread again: its latest answer, or everything from the reply `from` on. `at`:
 * when it was asked for (the outbox's time): read sent late, answers since stay unread.
 */
export const markThread = createServerFn({ method: 'POST' })
  .validator((d: { postId: number; read: boolean; from?: number; at?: number }) => {
    const from = d.from === undefined ? undefined : Number(d.from)
    if (from !== undefined && (!Number.isSafeInteger(from) || from < 0)) throw new Error('from must be a message id')
    return { postId: Number(d.postId), read: Boolean(d.read), from, before: lateCutoff(d.at) }
  })
  .handler(async ({ data }) => {
    // Sent late, the post may have a newer version, which has the thread now.
    const postId = currentMessageId(data.postId)
    const channelId = stmt('SELECT channel_id FROM messages WHERE id = ? AND thread_id IS NULL', true).get(postId) as string | undefined
    if (!channelId) throw new Error('That post is gone')
    if (data.read) markThreadRead(postId, data.before === undefined ? undefined : latestReplyId(postId, data.before))
    else markThreadUnread(postId, data.from)
    notify(channelId)
    return { ok: true }
  })

/**
 * The thread is on screen (components/Thread.tsx): a reminder about its post is read. Not in
 * getThread, which also runs for a preload (a touch or a hover on a link to it).
 */
export const threadShown = createServerFn({ method: 'POST' })
  .validator((postId: number) => Number(postId))
  .handler(async ({ data }) => {
    readNotificationsAbout([postTarget(currentMessageId(data))])
    return { ok: true }
  })

const metaOf = (meta: string | null) => {
  try {
    return meta ? (JSON.parse(meta) as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export const getThread = createServerFn({ method: 'GET' })
  .validator((id: number) => Number(id))
  .handler(async ({ data: postId }): Promise<ThreadPage | null> => {
    const t = threadRows(postId)
    if (!t) return null
    const channel = stmt('SELECT id, name, icon FROM channels WHERE id = ?').get(t.post.channel_id) as ThreadPage['channel']
    const saved = savedState()
    const toMsg = toMessage(saved)
    const agentMark = agentMarks([t.post.id, ...t.replies.map((r) => r.id)])
    const replies = t.replies.map((r) => {
      const failed = metaOf(r.meta).failedReply
      return { ...toMsg(r), agentMark: agentMark.get(r.id), failedReply: typeof failed === 'number' ? failed : null }
    })
    const answering = threadInfo([postId]).get(postId)?.answering ?? null
    const last = t.replies.at(-1)
    // My last reply with no answer, or a question to Claude with none yet (it's its own first reply).
    const latest = last ?? t.post
    const unanswered = !t.botAnswers || answering || agentMark.get(latest.id) === 'done' ? null
      : last ? (last.author === 'me' ? last.id : null)
      : t.post.author === 'me' ? t.post.id : null
    return {
      channel,
      post: { ...toMsg(t.post), agentMark: agentMark.get(t.post.id) },
      replies,
      lastReadId: t.lastReadId,
      canReply: t.canReply,
      botAnswers: t.botAnswers,
      answering,
      unanswered,
      draft: draftOf(postId)?.body ?? null,
    }
  })

/** Checks a reply's text: trimmed, not empty, not too long. */
const replyText = (text: unknown) => {
  const t = String(text ?? '').trim()
  if (!t) throw new Error('Nothing to send')
  if (t.length > MAX_REPLY) throw new Error('Too long')
  return t
}

/** Posts my reply in a post's thread, removes its draft and, on a post from a Claude run, starts the bot's answer. */
async function sendReply(postId: number, text: string) {
  const t = threadRows(postId)
  if (!t) throw new Error('That post is gone')
  if (!t.canReply) throw new Error('This post doesn’t take replies')
  const id = postMessage({ channel: t.post.channel_id, body: text, author: 'me', threadId: t.post.id })
  clearDraft(t.post.id)
  markThreadRead(t.post.id, id)
  if (!t.botAnswers) return { id, error: null as string | null }
  try {
    await startReply(id)
    return { id, error: null as string | null }
  } catch (e) {
    return { id, error: errorText(e) }
  }
}

/** My reply in a thread; on a post from a Claude run the bot starts answering it. Returns its id (and an error if it couldn't start). */
export const postReply = createServerFn({ method: 'POST' })
  .validator((d: { postId: number; text: string }) => ({ postId: Number(d.postId), text: replyText(d.text) }))
  .handler(async ({ data }) => sendReply(data.postId, data.text))

/** The Drafts page's "Send now": the thread's draft sent as my reply, as the reply box would. */
export const sendDraft = createServerFn({ method: 'POST' })
  .validator((postId: number) => Number(postId))
  .handler(async ({ data: postId }) => {
    const draft = draftOf(postId)
    if (!draft) throw new Error('That draft is gone')
    return sendReply(postId, replyText(draft.body))
  })

/** The Drafts page's Delete (these threads) and Delete all (no ids). Returns what went, for Undo. */
export const deleteDrafts = createServerFn({ method: 'POST' })
  .validator((d: { postIds?: number[] }) => ({ postIds: Array.isArray(d.postIds) ? d.postIds.map(Number) : undefined }))
  .handler(async ({ data }): Promise<RemovedDraft[]> => removeDrafts(data.postIds))

/** Undo of a Delete: the drafts back as they were (a thread with a newer draft keeps it). */
export const undoDeleteDrafts = createServerFn({ method: 'POST' })
  .validator((rows: RemovedDraft[]) =>
    (Array.isArray(rows) ? rows : []).map((r) => ({ postId: Number(r.postId), body: String(r.body ?? ''), updatedAt: Number(r.updatedAt) })),
  )
  .handler(async ({ data }) => ({ restored: restoreDrafts(data) }))

/** Everything in the thread up to this message read. */
export const setThreadRead = createServerFn({ method: 'POST' })
  .validator((d: { postId: number; lastReadId: number }) => ({ postId: Number(d.postId), lastReadId: Number(d.lastReadId) }))
  .handler(async ({ data }) => {
    if (!Number.isSafeInteger(data.lastReadId) || data.lastReadId < 0) throw new Error('lastReadId must be a message id')
    markThreadRead(data.postId, data.lastReadId)
    return { ok: true }
  })

export const stopAnswer = createServerFn({ method: 'POST' })
  .validator((replyId: number) => Number(replyId))
  .handler(async ({ data }) => ({ ok: stopReply(data) }))

/**
 * Asks again: my reply `replyId` gets a new answer. A "✗ Couldn't answer" to it is hidden first.
 */
export const retryAnswer = createServerFn({ method: 'POST' })
  .validator((replyId: number) => Number(replyId))
  .handler(async ({ data: replyId }) => {
    if (replyRunning(replyId)) return { ok: true }
    stmt(`UPDATE messages SET hidden_at = ? WHERE json_extract(meta, '$.failedReply') = ? AND hidden_at IS NULL`).run(
      Date.now(),
      replyId,
    )
    await startReply(replyId)
    return { ok: true }
  })
