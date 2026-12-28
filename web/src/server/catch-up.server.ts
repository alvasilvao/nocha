// Catch up: every channel's posts in one list, and what's unread a card per channel (functions/catch-up.ts). Server only.
import { stmt } from './db.server'
import { syncFeeds } from './feeds.server'
import { savedState, toMessage } from './message-view.server'
import type { Message } from './message-view.server'
import { drainOutbox, unreadByChannel } from './messages.server'
import { notificationText, summaryOf } from './push.server'
import { UNREAD_POST } from './unread.server'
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

/** A post as a row of Catch up's list. */
export type CatchUpPost = {
  id: number
  channel: { id: string; name: string; icon: string }
  title: string // as its notification's: without what its channel and day say already
  text: string // the line after it, '' if none
  replies: number
  unread: boolean
  day: string // YYYY-MM-DD
  time: string // HH:MM
}

/** The list goes back this far, as Reminders does; what's unread, however old. */
const LIST_MS = 30 * 86_400_000
const LIST_MAX = 300

/** Catch up's list: posts new and read, newest first, over the channels it covers (not muted, not gone). My own only when they count as new. */
export function catchUpPosts(now = Date.now()): CatchUpPost[] {
  drainOutbox()
  syncFeeds()
  const rows = stmt(
    `SELECT * FROM (
       SELECT m.id, m.author, m.body, m.created_at, c.id AS channelId, c.name, c.icon, c.label, (${UNREAD_POST}) AS unread,
         (SELECT COUNT(*) FROM messages t WHERE t.thread_id = m.id AND t.hidden_at IS NULL) AS replies
       FROM messages m JOIN channels c ON c.id = m.channel_id
       WHERE m.thread_id IS NULL AND m.hidden_at IS NULL AND c.muted = 0 AND c.id NOT IN (SELECT channel_id FROM gone_channels))
     WHERE unread OR (author != 'me' AND created_at >= ?)
     ORDER BY unread DESC, created_at DESC, id DESC LIMIT ?`,
  ).all(now - LIST_MS, LIST_MAX) as { id: number; body: string; created_at: number; channelId: string; name: string; icon: string; label: string; unread: number; replies: number }[]
  rows.sort((a, b) => b.created_at - a.created_at || b.id - a.id)
  return rows.map((r) => {
    const at = new Date(r.created_at)
    const title = notificationText(r.body, r.icon, r.label) || 'A post'
    const text = summaryOf(r.body)
    return {
      id: r.id,
      channel: { id: r.channelId, name: r.name, icon: r.icon },
      title,
      text: text === title ? '' : text,
      replies: r.replies,
      unread: r.unread === 1,
      day: ymd(at),
      time: hm(at),
    }
  })
}
