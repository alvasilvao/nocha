// Catch up: what's unread, a card per channel (functions/catch-up.ts). Server only.
import { syncFeeds } from './feeds.server'
import { savedState, toMessage } from './message-view.server'
import type { Message } from './message-view.server'
import { drainOutbox, unreadByChannel } from './messages.server'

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
