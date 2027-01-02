// Server functions for threads: read one, reply (which starts the bot's answer), mark read, stop
// an answer, try again. Logic in server/thread-view.server.ts, thread-actions.server.ts, answers.server.ts, threads.server.ts.
import { createServerFn } from '@tanstack/react-start'
import type { RemovedDraft } from '#/server/drafts.server'
import { draftOf, removeDrafts, restoreDrafts, saveDraft } from '#/server/drafts.server'
import { lateCutoff } from '#/server/late.server'
import { postTarget, readNotificationsAbout } from '#/server/notifications.server'
import { checkPasted } from '#/server/written.server'
import { askAgain, sendReply, setThreadState } from '#/server/thread-actions.server'
import { draftList, threadList, threadPage } from '#/server/thread-view.server'
import { stopReply } from '#/server/answers.server'
import { markThreadRead, markThreadsRead } from '#/server/threads.server'
import { currentMessageId } from '#/server/todos.server'
import { keyFrom, once } from '#/server/once.server'
import { ymd } from '#/lib/dates'

export type { DraftSummary, ReplyTo, ThreadPage, ThreadSummary } from '#/server/thread-view.server'

/** The longest reply I can send (a quote and a few paragraphs is ~1 KB). */
const MAX_REPLY = 20_000

/** The Threads & DMs page: every thread, by latest reply. */
export const getThreads = createServerFn({ method: 'GET' }).handler(async () => ({ threads: threadList(), today: ymd(new Date()) }))

/** The Drafts page: every reply typed and not sent, the latest first. */
export const getDrafts = createServerFn({ method: 'GET' }).handler(async () => draftList())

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
    setThreadState(data.postId, data.read, data.from, data.before)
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

export const getThread = createServerFn({ method: 'GET' })
  .validator((id: number) => Number(id))
  .handler(async ({ data }) => threadPage(data))

/** Checks a reply's text: trimmed, not empty, not too long. */
const replyText = (text: unknown) => {
  const t = String(text ?? '').trim()
  if (!t) throw new Error('Nothing to send')
  if (t.length > MAX_REPLY) throw new Error('Too long')
  return t
}

/** My reply in a thread; on a post from a Claude run the bot starts answering it. Returns its id (and an error if it couldn't start). */
export const postReply = createServerFn({ method: 'POST' })
  .validator((d: { postId: number; text: string; pasted?: number; key?: string }) => ({ postId: Number(d.postId), text: replyText(d.text), pasted: checkPasted(d.pasted), key: keyFrom(d.key) }))
  .handler(async ({ data }) => once(data.key, () => sendReply(data.postId, data.text, data.pasted)))

/** The button under a plan (Create project, Create job, Use script): my yes to that plan, as a reply. */
export const acceptPlan = createServerFn({ method: 'POST' })
  .validator((d: { postId: number; plan: number }) => {
    if (!Number.isSafeInteger(d?.postId) || !Number.isSafeInteger(d.plan)) throw new Error('Choose a plan')
    return { postId: d.postId, plan: d.plan }
  })
  .handler(async ({ data }) => sendReply(data.postId, '', 0, data.plan))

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
    await askAgain(replyId)
    return { ok: true }
  })
