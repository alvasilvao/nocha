// Threads as pages show them: one with its replies, the Threads page and the Drafts page
// (functions/threads.ts). Server only.
import { stmt } from './db.server'
import { allDrafts, draftOf, listDrafts } from './drafts.server'
import type { DraftRow } from './drafts.server'
import { preview } from './markdown.server'
import { savedState, toMessage } from './message-view.server'
import type { Message } from './message-view.server'
import { agentMarks } from './answers.server'
import { mentionOf, mentionable, whoAnswers } from './mentions.server'
import { type PlanAction, listThreads, metaOf, planAction, planWaiting, threadInfo, threadRows } from './threads.server'
import type { RunView } from './answer-runs.server'
import { hm, shortWhen, ymd } from '#/lib/dates'
import type { Mentionable } from '#/lib/mentions'
import { postTitle } from './post-title.server'

type ThreadMessage = Message & {
  /** A bot's "✗ Couldn't answer" to my reply with this id: Try again reruns it. */
  failedReply: number | null
}

export type ThreadPage = {
  channel: { id: string; name: string; icon: string }
  post: Message
  title: string // the post's (its first heading or line)
  replies: ThreadMessage[]
  /** The thread's read marker before this visit (where "New" goes). */
  lastReadId: number
  canReply: boolean
  /** The conversation that made the post answers my replies (a post from a Claude run). */
  botAnswers: boolean
  /** The name of who answers a reply naming no one, or null: nobody, the thread is my notes on the post. */
  answers: string | null
  /** The agents a reply can ask with @. */
  mentionable: Mentionable[]
  answering: RunView | null
  /** My last reply, when nothing answered it and nothing is answering it (stopped, crashed). */
  unanswered: number | null
  /** The reply with a plan waiting for my yes (a project's, a job's script's), or null. */
  plan: number | null
  /** What that yes does: its button. */
  planAction: PlanAction | null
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
  day: string // its day, YYYY-MM-DD, and time, HH:MM
  time: string
  last: { who: string; mine: boolean; text: string } // the latest reply, one line
  unread: number
  /** Whether anyone but me replied: only those can be marked unread. */
  answered: boolean
  answering: RunView | null
  /** A reply I've typed and not sent. */
  hasDraft: boolean
}

/** The Threads & DMs page: every thread, by latest reply, so it reads by day as Reminders does. */
export function threadList(): ThreadSummary[] {
  const drafts = allDrafts()
  const threads = listThreads().sort((a, b) => b.lastAt - a.lastAt)
  return threads.map((t) => ({
    postId: t.postId,
    channel: t.channel,
    title: t.title || 'A post',
    replies: t.replies,
    when: shortWhen(t.lastAt),
    day: ymd(new Date(t.lastAt)),
    time: hm(new Date(t.lastAt)),
    last: {
      who: t.last.authorName,
      mine: t.last.mine,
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
    title: d.title || 'A post',
    when: shortWhen(d.updatedAt),
    text: preview(d.body),
  }))

/** What a reply box on the page needs of a post's thread (components/threads/CardReply.tsx). */
export type ReplyTo = Pick<ThreadPage, 'title' | 'answers' | 'botAnswers' | 'mentionable' | 'draft'> & {
  post: Pick<Message, 'id' | 'noteId' | 'author' | 'createdAt'>
}

export function replyTo(postId: number): ReplyTo | null {
  const t = threadPage(postId)
  if (!t) return null
  const { title, answers, botAnswers, mentionable, draft, post } = t
  return { title, answers, botAnswers, mentionable, draft, post: { id: post.id, noteId: post.noteId, author: post.author, createdAt: post.createdAt } }
}

/** A post's thread, or null if it's gone. */
export function threadPage(postId: number): ThreadPage | null {
  const t = threadRows(postId)
  if (!t) return null
  const { label, ...channel } = stmt('SELECT id, name, icon, label FROM channels WHERE id = ?').get(t.post.channel_id) as ThreadPage['channel'] & { label: string }
  const saved = savedState()
  const toMsg = toMessage(saved)
  const agentMark = agentMarks([t.post.id, ...t.replies.map((r) => r.id)])
  const replies = t.replies.map((r) => {
    const failed = metaOf(r.meta).failedReply
    return { ...toMsg(r), agentMark: agentMark.get(r.id), failedReply: typeof failed === 'number' ? failed : null }
  })
  const waiting = planWaiting(t)
  const answering = threadInfo([postId]).get(postId)?.answering ?? null
  const last = t.replies.at(-1)
  // My last reply with no answer, or a question to Claude with none yet (it's its own first reply).
  const latest = last ?? t.post
  const asks = t.botAnswers || (last !== undefined && last.author === 'me' && mentionOf(last.meta) !== null)
  const unanswered = !asks || answering || agentMark.get(latest.id) === 'done' ? null
    : last ? (last.author === 'me' ? last.id : null)
    : t.post.author === 'me' ? t.post.id : null
  return {
    channel,
    post: { ...toMsg(t.post), agentMark: agentMark.get(t.post.id) },
    title: postTitle(t.post.body, { icon: channel.icon, label }) || 'A post',
    replies,
    lastReadId: t.lastReadId,
    canReply: t.canReply,
    botAnswers: t.botAnswers,
    answers: whoAnswers(t),
    mentionable: mentionable(t),
    answering,
    unanswered,
    plan: answering ? null : (waiting?.id ?? null),
    planAction: answering || !waiting ? null : planAction(waiting),
    draft: draftOf(postId)?.body ?? null,
  }
}
