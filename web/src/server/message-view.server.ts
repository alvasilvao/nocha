// Messages as pages show them (functions/nocha.ts, functions/threads.ts): rendered, with their day and time and
// what's on To-do and Read later. Server only.
import { stmt } from './db.server'
import { links, renderMarkdown } from './markdown.server'
import { fetchPreview } from './link-titles.server'
import { previewsOf } from './link-previews.server'
import type { MessageRow } from './messages.server'
import { readStamp } from './hash.server'
import { hashOf } from './notes.server'
import { allReactions } from './reactions.server'
import { allReminders } from './reminders.server'
import { messagesWithOpenTodos } from './todos.server'
import type { Message } from '#/functions/nocha'

export const DAY_MS = 86_400_000
const startOfDay = (t: number) => new Date(t).setHours(0, 0, 0, 0)
export const hhmm = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

function dayLabel(t: number) {
  const diff = Math.round((startOfDay(Date.now()) - startOfDay(t)) / DAY_MS)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
}

export function shortWhen(t: number) {
  const diff = Math.round((startOfDay(Date.now()) - startOfDay(t)) / DAY_MS)
  if (diff === 0) return hhmm(t)
  if (diff === 1) return 'Yesterday'
  if (diff < 7) return new Date(t).toLocaleDateString('en-GB', { weekday: 'short' })
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

/**
 * What's open on the To-do and Read later lists, to mark messages and links, and every message's
 * reactions and reminder. Read once per request.
 */
export function savedState() {
  const todo = messagesWithOpenTodos()
  const read = new Set(stmt(`SELECT url FROM saved WHERE kind = 'read' AND done_at IS NULL`, true).all() as string[])
  return { todo, read, reactions: allReactions(), reminders: allReminders() }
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
    author: m.author,
    authorName: m.author_name,
    authorIcon: m.author_icon,
    html: renderMarkdown(m.body, { pictures: loadsWeb(m) }),
    createdAt: m.created_at,
    time: hhmm(m.created_at),
    day: dayLabel(m.created_at),
    todo: saved.todo.has(m.id),
    savedUrls: saved.read.size ? links(m.body).map((l) => l.url).filter((u) => saved.read.has(u)) : [],
    noteId: m.note_id,
    noteBody: m.note_id ? m.body : null,
    noteHash: m.note_id ? hashOf(m.body) : null,
    noteAt: readStamp(),
    isReply: !!m.thread_id,
    reactions: saved.reactions.get(m.id) ?? [],
    reminder: reminderOf(saved.reminders.get(m.id)),
    previews: previewsOf(m.id, m.body, fetchPreview, loadsWeb(m)),
  })

const reminderOf = (dueAt: number | undefined) => (dueAt === undefined ? null : { dueAt, due: dueAt <= Date.now() })

