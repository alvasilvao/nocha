// Catch up: what's unread, a card per channel (functions/catch-up.ts). Server only.
import { stmt } from './db.server'
import { syncFeeds } from './feeds.server'
import { savedState, toMessage } from './message-view.server'
import type { Message } from './message-view.server'
import { drainOutbox, unreadByChannel } from './messages.server'
import { notificationText } from './push.server'
import { hm, ymd } from '#/lib/dates'

export type CatchUpChannel = {
  kind: 'channel'
  channel: { id: string; name: string; icon: string }
  messages: Message[]
  unread: number // all unread posts in the channel; more than messages.length when they didn't all fit
  upToId: number // "Mark read" marks up to here: the last post shown, never one not shown
}

export type CatchUpCard = CatchUpChannel

/**
 * Every channel with unread posts, most recently updated first, with (the first 50 of) those posts.
 * New thread answers aren't here: they're on Threads & DMs; nor posts whose reminder came due (on
 * Reminders), nor notes others changed (on New in notes: getNotesNews).
 */
export function catchUp(): CatchUpCard[] {
  drainOutbox()
  syncFeeds()
  const toMsg = toMessage(savedState())
  return unreadByChannel().map((c) => ({ kind: 'channel', ...c, messages: c.messages.map(toMsg) }))
}

/** A post already read, as a row of Earlier. */
export type EarlierPost = {
  id: number
  channel: { id: string; name: string; icon: string }
  title: string // as its notification's: without what its channel and day say already
  day: string // YYYY-MM-DD
  time: string // HH:MM
}

/** Earlier goes back this far, as Reminders does. */
const EARLIER_MS = 30 * 86_400_000
const EARLIER_MAX = 300

/** Posts already read, newest first, over the channels Catch up covers (not muted, not gone). Not my own. */
export function earlierPosts(now = Date.now()): EarlierPost[] {
  const rows = stmt(
    `SELECT m.id, m.body, m.created_at, c.id AS channelId, c.name, c.icon, c.label
     FROM messages m JOIN channels c ON c.id = m.channel_id JOIN reads r ON r.channel_id = c.id
     WHERE m.thread_id IS NULL AND m.hidden_at IS NULL AND m.author != 'me' AND m.id <= r.last_read_id AND m.created_at >= ?
       AND c.muted = 0 AND c.id NOT IN (SELECT channel_id FROM gone_channels)
     ORDER BY m.created_at DESC, m.id DESC LIMIT ?`,
  ).all(now - EARLIER_MS, EARLIER_MAX) as { id: number; body: string; created_at: number; channelId: string; name: string; icon: string; label: string }[]
  return rows.map((r) => {
    const at = new Date(r.created_at)
    return {
      id: r.id,
      channel: { id: r.channelId, name: r.name, icon: r.icon },
      title: notificationText(r.body, r.icon, r.label) || 'A post',
      day: ymd(at),
      time: hm(at),
    }
  })
}
