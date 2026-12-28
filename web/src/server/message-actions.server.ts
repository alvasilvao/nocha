// One message: finding it, hiding it (functions/messages.ts), and putting it on To-do (functions/todos.ts). Server only.
import { channelWords } from '#/lib/channel-named'
import { notify } from './bus.server'
import { stmt } from './db.server'
import { preview } from './markdown.server'
import { didLook } from './look-around.server'
import { addTodo, currentMessageId, messageTodoLine, openTodosFor, removeLines } from './todos.server'

export const messageById = (id: number) =>
  stmt('SELECT id, channel_id, body FROM messages WHERE id = ?').get(id) as
    | { id: number; channel_id: string; body: string }
    | undefined

/** Where a message is now (/messages/<id> links): its channel, and its id after any newer version replaced it. */
export function whereIs(messageId: number) {
  const id = currentMessageId(messageId)
  const row = stmt(
      `SELECT c.name, m.thread_id AS thread FROM messages m JOIN channels c ON c.id = m.channel_id
       WHERE m.id = ? AND m.hidden_at IS NULL`,
    )
    .get(id) as { name: string; thread: number | null } | undefined
  // A reply: its thread, at it.
  return row ? { channel: row.name, id, thread: row.thread } : null
}

/** Hides a message (hidden: true) or brings it back. */
export function hideMessage(messageId: number, hidden: boolean) {
  const m = messageById(messageId)
  if (!m) throw new Error('No such message')
  stmt('UPDATE messages SET hidden_at = ? WHERE id = ?').run(hidden ? Date.now() : null, m.id)
  notify(m.channel_id)
}

/**
 * Puts a message (or one `item` in it) on To-do, as a line in today's note linking back to it, or takes
 * its open to-dos off (all of them without `item`). Without `want`, it toggles. Whether it's on now.
 */
export function putMessageOnTodo(messageId: number, item: string | null, want?: boolean) {
  const m = stmt(
    'SELECT m.id, m.body, m.note_id, c.id AS channel_id, c.name, c.bot_label FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.id = ?',
  ).get(messageId) as { id: number; body: string; note_id: string | null; channel_id: string; name: string; bot_label: string | null } | undefined
  if (!m) throw new Error('No such message')
  const channel = channelWords(m.name, m.bot_label).replace(/[[\]|]/g, '') // a link's text
  const text = item || preview(m.body) || `Message in ${channel}`
  const line = messageTodoLine(text, channel, m.id, m.note_id)
  const all = openTodosFor(m.id)
  // The one for this item: same text before the link (the link may point at an older version).
  const mine = item ? all.filter((t) => t.text.startsWith(`${text} ([`)) : all
  const on = want ?? !mine.length

  if (on && !mine.length) addTodo(line)
  if (on) didLook('todo')
  if (!on) {
    const byNote = new Map<string, string[]>()
    for (const t of mine) byNote.set(t.noteId, [...(byNote.get(t.noteId) ?? []), t.raw])
    for (const [noteId, raws] of byNote) removeLines(noteId, raws)
  }
  notify(m.channel_id)
  return on
}
