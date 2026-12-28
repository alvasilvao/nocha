// Which posts are unread: the one rule, for channels, Catch up, Home and the app icon's number. Server only.
import { stmt } from './db.server'
import { DM_PREFIX } from '#/lib/dm'

/**
 * SQL: is post `m` unread? Not hidden, not a reply (threads.server.ts has theirs), and past its channel's
 * read cursor, unless it was marked read or unread by itself (post_reads). My own counts too: one written
 * while the channel had news; not in a DM, where it's a question and what's new is its answers (its thread).
 */
export const UNREAD_POST = `m.thread_id IS NULL AND m.hidden_at IS NULL
  AND NOT (m.author = 'me' AND m.channel_id LIKE '${DM_PREFIX}%')
  AND COALESCE((SELECT NOT read FROM post_reads WHERE message_id = m.id),
    m.id > COALESCE((SELECT last_read_id FROM reads WHERE channel_id = m.channel_id), 0))`

/** Whether a channel has a post not read yet. */
export const anyUnread = (channelId: string) => !!stmt(`SELECT 1 FROM messages m WHERE m.channel_id = ? AND ${UNREAD_POST} LIMIT 1`, true).get(channelId)
