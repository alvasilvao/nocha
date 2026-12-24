// Catch up: what's unread, a card per channel (functions/catch-up.ts). Server only.
import { stmt } from './db.server'
import { syncFeeds } from './feeds.server'
import { savedState, toMessage } from './message-view.server'
import type { Message } from './message-view.server'
import { drainOutbox, unreadByChannel } from './messages.server'
import { DUE_REMINDER } from './due-reminder.server'

export type CatchUpChannel = {
  kind: 'channel'
  channel: { id: string; name: string; icon: string }
  messages: Message[]
  unread: number // all unread posts in the channel; more than messages.length when they didn't all fit
  upToId: number // "Mark read" marks up to here: the last post shown, never one not shown (0: none)
  reminders: Message[] // posts whose reminder came due ("Mark read" clears them)
}

export type CatchUpCard = CatchUpChannel

/**
 * Every channel with unread posts or due reminders, most recently updated first, with (the first
 * 50 of) those posts and the reminders. New thread answers aren't here: they're on the Threads page;
 * nor notes others changed: they're on New in notes (getNotesNews).
 */
export function catchUp(): CatchUpCard[] {
  drainOutbox()
  syncFeeds()
  const toMsg = toMessage(savedState())
  const cards = unreadByChannel().map((c): CatchUpChannel => ({ kind: 'channel', ...c, messages: c.messages.map(toMsg), reminders: [] }))
  const due = stmt(
      `SELECT m.id, m.author, m.author_name, m.author_icon, m.body, m.created_at, m.note_id, m.meta, m.channel_id, c.name, c.icon
       FROM reminders rm JOIN messages m ON m.id = rm.message_id JOIN channels c ON c.id = m.channel_id
       WHERE ${DUE_REMINDER} ORDER BY rm.due_at`,
    )
    .all() as (Parameters<typeof toMsg>[0] & { channel_id: string; name: string; icon: string })[]
  for (const r of due) {
    let card = cards.find((c) => c.channel.id === r.channel_id)
    if (!card) {
      // A channel with only reminders: first, they're what I asked to see again.
      card = { kind: 'channel', channel: { id: r.channel_id, name: r.name, icon: r.icon }, messages: [], unread: 0, upToId: 0, reminders: [] }
      cards.unshift(card)
    }
    card.reminders.push(toMsg(r))
  }
  return cards
}
