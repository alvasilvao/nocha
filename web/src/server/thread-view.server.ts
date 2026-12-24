// Threads as pages show them: one with its replies, the Threads page and the Drafts page
// (functions/threads.ts). Server only.
import { stmt } from './db.server'
import { allDrafts, draftOf, listDrafts } from './drafts.server'
import type { DraftRow } from './drafts.server'
import { preview } from './markdown.server'
import { savedState, shortWhen, toMessage } from './message-view.server'
import type { Message } from './message-view.server'
import { agentMarks, listThreads, threadInfo, threadRows } from './threads.server'
import type { RunView } from './threads.server'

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
export function threadList(): ThreadSummary[] {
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
}

/** One row of the Drafts page. */
export type DraftSummary = {
  postId: number
  channel: DraftRow['channel']
  title: string // the post's title (its first heading or line)
  when: string // last typed
  text: string // the draft, one line
}

/** The Drafts page: every reply typed and not sent, the latest first. */
export const draftList = (): DraftSummary[] =>
  listDrafts().map((d) => ({
    postId: d.postId,
    channel: d.channel,
    title: preview(d.postBody) || 'A post',
    when: shortWhen(d.updatedAt),
    text: preview(d.body),
  }))

const metaOf = (meta: string | null) => {
  try {
    return meta ? (JSON.parse(meta) as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** A post's thread, or null if it's gone. */
export function threadPage(postId: number): ThreadPage | null {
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
}
