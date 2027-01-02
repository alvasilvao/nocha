// Messages as pages show them (functions/channels.ts, functions/catch-up.ts, functions/threads.ts): rendered,
// with their day and time and what's on To-do. Server only.
import { drawnOf } from './drawn-blocks.server'
import { renderMarkdown } from './markdown.server'
import { noteHtml } from './note-html.server'
import { parseDaily } from './periodic.server'
import { fetchPreview } from './link-titles.server'
import { previewsOf } from './link-previews.server'
import type { MessageRow } from './messages.server'
import { readStamp } from './hash.server'
import { hashOf } from './notes.server'
import { allReactions } from './reactions.server'
import { allReminders } from './reminders.server'
import { messagesWithOpenTodos } from './todos.server'
import type { LinkPreview } from './link-previews.server'
import type { AgentMark } from './answers.server'
import type { ThreadInfo } from './threads.server'
import { daysAgo, hm, longDay, parseDay } from '#/lib/dates'
import { agentOfDm } from '#/lib/dm'
import { postDay } from '#/lib/post-title'

/**
 * How a message is drawn wherever it's shown (components/MessageItem.tsx). It's decided here, by what the message is,
 * so no page can show it another way. 'day': a day's note in the Journal, a page of my own. 'entry': a channel's post,
 * led by its heading. 'chat': a message by someone (a DM, a reply, anything else in the Journal).
 */
export type Look = 'day' | 'entry' | 'chat'

export function lookOf(m: Pick<MessageRow, 'channel_id' | 'thread_id' | 'note_id'>): Look {
  if (m.thread_id || agentOfDm(m.channel_id) !== null) return 'chat'
  if (m.channel_id !== 'daily') return 'entry'
  return m.note_id && parseDaily(m.note_id) ? 'day' : 'chat'
}

export type Message = {
  id: number
  look: Look
  author: string
  authorName: string
  authorIcon: string | null
  /** Its text, rendered; '' for one shown as a note (`noteHtml`) wherever it is. */
  html: string
  createdAt: number
  time: string
  day: string
  todo: boolean // an open to-do in the notes links to it
  noteId: string | null // the note it is (a post in a channel's folder), to edit it in place
  /** The tables, callouts and cards of a note shown in the editor, drawn (drawn-blocks.server.ts). */
  noteDrawn?: Record<string, string>
  /** A note of mine (or a day), drawn as its editor will (note-html.server.ts); none if it's too long. */
  noteHtml?: string
  noteBody: string | null // the note's text and its hash (what an edit is saved over)
  noteHash: string | null
  /** When noteBody was read, to order versions (lib/note-version.ts). */
  noteAt: number
  thread?: ThreadInfo // on a channel page: replies, unread answers, whether it takes replies, answering
  isReply: boolean // a reply in a thread (no reminders on those)
  reactions: string[] // my emoji reactions, in the order added
  /** On a message of mine an agent answers (channel and thread pages): how that's going. */
  agentMark?: AgentMark
  /** "Remind me": when it comes back; due: it has (shown as a reminder until I see its channel). */
  reminder: { dueAt: number; due: boolean } | null
  /** Cards for its links (one or two of them), once their pages were looked at (server/link-previews.server.ts). */
  previews: LinkPreview[]
}

/** The day over a post: its note's, if it's named by one, as when it was made can be another day in another time zone. */
function dayOver(m: Pick<MessageRow, 'note_id' | 'created_at'>) {
  const day = postDay({ noteId: m.note_id, createdAt: m.created_at })
  const diff = daysAgo(parseDay(day).getTime())
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return longDay(day)
}

/**
 * What's open on To-do, to mark messages, and every message's reactions and reminder. Read once per request.
 */
export function savedState() {
  const todo = messagesWithOpenTodos()
  return { todo, reactions: allReactions(), reminders: allReminders() }
}

/**
 * Whether a message's pictures and link previews are fetched without a tap: one whose run had the web (meta.web,
 * from bin/job-session and bin/bot-reply, never from the run), which could have sent anything out itself, or
 * one I wrote here. Not a note of mine: jobs without the web write in those too.
 */
export function loadsWeb(m: { author: string; note_id?: string | null; meta?: string | null }) {
  if (m.author === 'me') return !m.note_id
  try {
    const web = (JSON.parse(m.meta ?? '{}') as { web?: unknown }).web
    return web === true || web === 'true'
  } catch {
    return false
  }
}

export const toMessage =
  (saved: ReturnType<typeof savedState>) =>
  (m: MessageRow): Message => ({
    id: m.id,
    look: lookOf(m),
    author: m.author,
    authorName: m.author_name,
    authorIcon: m.author_icon,
    html: lookOf(m) === 'day' ? '' : renderMarkdown(m.body, { pictures: loadsWeb(m) }),
    createdAt: m.created_at,
    time: hm(new Date(m.created_at)),
    day: dayOver(m),
    todo: saved.todo.has(m.id),
    noteId: m.note_id,
    noteBody: m.note_id ? m.body : null,
    ...(m.note_id && (m.author === 'me' || lookOf(m) === 'day') && { noteDrawn: drawnOf(m.body), noteHtml: noteHtml(m.body, m.note_id.slice(m.note_id.lastIndexOf('/') + 1), { shortQuotes: true }) }),
    noteHash: m.note_id ? hashOf(m.body) : null,
    noteAt: readStamp(),
    isReply: !!m.thread_id,
    reactions: saved.reactions.get(m.id) ?? [],
    reminder: reminderOf(saved.reminders.get(m.id)),
    previews: previewsOf(m.id, m.body, fetchPreview, loadsWeb(m)),
  })

const reminderOf = (dueAt: number | undefined) => (dueAt === undefined ? null : { dueAt, due: dueAt <= Date.now() })

