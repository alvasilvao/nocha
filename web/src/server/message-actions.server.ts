// One message: finding it, and hiding it (functions/messages.ts). Server only.
import { notify } from './bus.server'
import { stmt } from './db.server'
import { currentMessageId } from './todos.server'

export const messageById = (id: number) =>
  stmt('SELECT id, channel_id, body FROM messages WHERE id = ?').get(id) as
    | { id: number; channel_id: string; body: string }
    | undefined

/** Where a message is now (/m/<id> links): its channel, and its id after any newer version replaced it. */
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
