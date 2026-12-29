// Channels: a channel's page, what's read in it, and its settings (functions/channels.ts). Server only.
import type { AgentIntro } from './dm.server'
import type { ReplyTo } from './thread-view.server'
import { notify } from './bus.server'
import { db, stmt } from './db.server'
import { syncFeeds } from './feeds.server'
import { gettingStarted } from './getting-started.server'
import { storedAt } from './late.server'
import { savedState, toMessage } from './message-view.server'
import type { Message } from './message-view.server'
import { channelMessages, drainOutbox } from './messages.server'
import { markSeen, newNotesSeen } from './notes-new.server'
import { setNotificationsRead } from './notifications.server'
import { clearDueReminders } from './reminders.server'
import { agentMarks } from './answers.server'
import { markThreadUnread, markThreadsRead, threadInfo } from './threads.server'
import { currentMessageId } from './todos.server'
import { UNREAD_POST } from './unread.server'
import { timelineOrder } from '#/lib/dates'
import { standingName } from '#/lib/post-title'
import { DEFAULT_AGENT, DM_CHANNEL, OLD_DM_CHANNEL, agentOfDm } from '#/lib/dm'

export type ChannelSummary = {
  id: string
  name: string
  icon: string
  hue: number // avatar tint of the channel and its bot (lib/avatar-hue.ts)
  unread: number
  lastAt: number | null
  lastWhen: string
  lastPreview: string
  starred: boolean // in Starred, on top, instead of in Channels
  muted: boolean // unread still counted per channel, but left out of totals and Catch up
  push: boolean // 🔔: new messages send a push notification (if not muted)
  /** A direct message with an agent (under DM agents on Home, not Channels; lib/dm.ts): who it's with. */
  dm: { label: string; icon: string } | null
  /** A DM's answers not read yet: a dot on its row. They count on Threads & DMs, not here as unread. */
  answers?: number
  /** Its folder, when it's the Getting started channel: its menu removes it. */
  gettingStarted?: string
}

/** Who a channel is a DM with (lib/dm.ts), or null for a channel. */
export const dmOf = (id: string, label: string | null, icon: string | null): ChannelSummary['dm'] =>
  agentOfDm(id) !== null ? { label: label ?? DEFAULT_AGENT.label, icon: icon ?? DEFAULT_AGENT.icon } : null

export type ChannelPage = {
  channel: { id: string; name: string; icon: string; silent: boolean; dm: ChannelSummary['dm']; gettingStarted: string | null } // silent: no notifications (off, or muted); gettingStarted: its folder, when it's that channel
  messages: Message[]
  /** Notes in the channel's folder that aren't named by a date: standing notes, shown on top, out of the timeline. */
  pinned: Message[]
  lastReadId: number
  /** A DM's: who its agent is, as last known (dm.server.ts lastIntro). */
  intro?: AgentIntro | null
  /** For the reply box under a channel's last post. */
  reply?: ReplyTo | null
  /** When a job of it runs next, as last known (channel-about.server.ts). */
  nextRun?: number | null
}

/** A post in the timeline: not a note, or a note named by its date ('2026-12-14', '2026-12-14 Ride'). */
const onTimeline = (noteId: string | null) => !noteId || standingName(noteId) === null

/**
 * A channel by its name (its URL: /channels/football), with its messages (channelMessages: the latest, or
 * from an older one linked to). Given the channel's id instead (an old URL), it
 * returns only `redirectTo`, the name to go to.
 */
export function channelPage(name: string, from?: number): ChannelPage | { redirectTo: string } | null {
  drainOutbox()
  syncFeeds()
  const row = stmt('SELECT id, name, icon, muted, push, bot_label, bot_icon FROM channels WHERE name = ?').get(name) as
    | { id: string; name: string; icon: string; muted: number; push: number; bot_label: string | null; bot_icon: string | null }
    | undefined
  if (!row) {
    if (name === OLD_DM_CHANNEL) return { redirectTo: DM_CHANNEL } // an old link
    const byId = stmt('SELECT name FROM channels WHERE id = ?', true).get(name) as string | undefined
    return byId ? { redirectTo: byId } : null
  }
  const { id, muted, push, bot_label, bot_icon, ...rest } = row
  const started = gettingStarted()
  const channel = { id, ...rest, silent: muted === 1 || push !== 1, dm: dmOf(id, bot_label, bot_icon), gettingStarted: started?.id === id ? started.folder : null }
  // Where "New" goes: before the first unread post; all read, after the latest message.
  const firstUnread = stmt(`SELECT MIN(m.id) FROM messages m WHERE m.channel_id = ? AND ${UNREAD_POST}`, true).get(id) as number | null
  const lastReadId = firstUnread !== null ? firstUnread - 1 : latestId(id)
  const saved = savedState()
  const all = timelineOrder(channelMessages(id, from)).map(toMessage(saved))
  const messages = all.filter((m) => onTimeline(m.noteId))
  const pinned = (
    stmt(
        `SELECT id, channel_id, author, author_name, author_icon, body, created_at, note_id, meta FROM messages
         WHERE channel_id = ? AND thread_id IS NULL AND hidden_at IS NULL AND note_id IS NOT NULL ORDER BY note_id`,
      )
      .all(id) as Parameters<ReturnType<typeof toMessage>>[0][]
  )
    .filter((r) => !onTimeline(r.note_id))
    .map(toMessage(saved))
  const threads = threadInfo([...pinned, ...messages].map((m) => m.id))
  for (const m of [...pinned, ...messages]) m.thread = threads.get(m.id)
  const marks = agentMarks([...pinned, ...messages].filter((m) => m.author === 'me').map((m) => m.id))
  for (const m of [...pinned, ...messages]) m.agentMark = marks.get(m.id)
  // Its due reminders are done once the page shows them (ChannelRoute.tsx), not here: this also
  // runs for a preload (an unread channel in view in the sidebar), which isn't seeing them.
  return { channel, messages, pinned, lastReadId }
}

// ── What's read ──────────────────────────────────────────────────────────────────────────

/** A channel's newest message (up to `before`, for a change sent late), 0 if none. */
const latestId = (channelId: string, before?: number) =>
  ((before === undefined
    ? stmt('SELECT MAX(id) FROM messages WHERE channel_id = ?', true).get(channelId)
    : stmt(`SELECT MAX(id) FROM messages m WHERE channel_id = ? AND ${storedAt()} <= ?`, true).get(channelId, before)) as number | null) ?? 0

/** A channel's read cursor set to exactly this (back too: Mark unread): all after it is unread. */
function setCursor(channelId: string, lastReadId: number) {
  stmt(
    `INSERT INTO reads (channel_id, last_read_id) VALUES (?, ?)
     ON CONFLICT(channel_id) DO UPDATE SET last_read_id = excluded.last_read_id`,
  ).run(channelId, lastReadId)
  stmt('DELETE FROM post_reads WHERE message_id > ? AND message_id IN (SELECT id FROM messages WHERE channel_id = ?)').run(lastReadId, channelId)
}

/** A channel's read cursor moved forward to this, never back: all up to it is read, one marked unread too. */
function cursorForward(channelId: string, lastReadId: number) {
  stmt(
    `INSERT INTO reads (channel_id, last_read_id) VALUES (?, ?)
     ON CONFLICT(channel_id) DO UPDATE SET last_read_id = MAX(last_read_id, excluded.last_read_id)`,
  ).run(channelId, lastReadId)
  stmt('DELETE FROM post_reads WHERE message_id <= ? AND message_id IN (SELECT id FROM messages WHERE channel_id = ?)').run(lastReadId, channelId)
}

/** One post read, or unread again, and no other in its channel (Catch up's list). */
export function markPostRead(postId: number, read: boolean) {
  const id = currentMessageId(postId)
  const channelId = stmt('SELECT channel_id FROM messages WHERE id = ? AND thread_id IS NULL', true).get(id) as string | undefined
  if (!channelId) return // gone since
  db.transaction(() => {
    stmt('DELETE FROM post_reads WHERE message_id = ?').run(id)
    const cursor = (stmt('SELECT last_read_id FROM reads WHERE channel_id = ?', true).get(channelId) as number | undefined) ?? 0
    if (id <= cursor !== read) stmt('INSERT INTO post_reads (message_id, read) VALUES (?, ?)').run(id, read ? 1 : 0)
  })()
  notify(channelId)
}

/**
 * Moves a channel's read cursor: everything up to and including lastReadId counts as read. Only
 * forward, unless back (Mark unread from here).
 */
export function moveCursor(channelId: string, lastReadId: number, back: boolean) {
  if (!stmt('SELECT 1 FROM channels WHERE id = ?').get(channelId)) throw new Error('No such channel')
  if (back) setCursor(channelId, lastReadId)
  else cursorForward(channelId, lastReadId)
}

/**
 * Catch up's Mark all read: every channel's posts. Threads, reminders and New in notes keep their own
 * read state. `before`: only what was there by then (late.server.ts).
 */
export function markPostsRead(before?: number) {
  db.transaction(() => {
    for (const { id } of stmt('SELECT id FROM channels').all() as { id: string }[]) cursorForward(id, latestId(id, before))
  })()
}

/** All that Home counts read: posts, threads and reminders; and (notes, Shift+Esc's) New in notes. `before`: as markPostsRead's. */
export function markEverythingRead(notes: boolean, before?: number) {
  markPostsRead(before)
  markThreadsRead(undefined, before)
  clearDueReminders(undefined, before)
  setNotificationsRead('all', true, Date.now(), before)
  if (notes) markSeen(newNotesSeen(before))
}

/** Everything in the channel read (up to `before`: late.server.ts), or its latest message unread again (a DM's: the agent's latest, an answer in its thread). */
export function markChannelRead(channelId: string, read: boolean, before?: number) {
  const latest =
    (stmt(`SELECT MAX(id) FROM messages WHERE channel_id = ? AND thread_id IS NULL AND hidden_at IS NULL`, true)
      .get(channelId) as number | null) ?? 0
  if (!latest) return
  if (read) {
    // Posts only: its threads and reminders keep their own read state (their own rows). A DM is its threads.
    cursorForward(channelId, latestId(channelId, before))
    if (agentOfDm(channelId)) markThreadsRead(channelId, before)
  } else if (agentOfDm(channelId)) {
    const last = stmt(
      `SELECT m.id, m.thread_id FROM messages m WHERE m.channel_id = ? AND m.author != 'me' AND m.hidden_at IS NULL
         AND (m.thread_id IS NULL OR EXISTS (SELECT 1 FROM messages p WHERE p.id = m.thread_id AND p.hidden_at IS NULL))
       ORDER BY m.id DESC LIMIT 1`,
    ).get(channelId) as { id: number; thread_id: number | null } | undefined
    if (!last) return // only mine: never unread
    if (last.thread_id === null) setCursor(channelId, last.id - 1)
    else markThreadUnread(last.thread_id)
  } else {
    setCursor(channelId, latest - 1)
  }
  notify(channelId)
}

/** Mutes a channel, or turns its push notifications on or off. */
export function setFlag(channelId: string, flag: 'muted' | 'push', on: boolean) {
  // flag is one of two fixed column names (checked in functions/channels.ts), never user text.
  stmt(`UPDATE channels SET ${flag} = ? WHERE id = ?`).run(on ? 1 : 0, channelId)
  notify(channelId)
}
