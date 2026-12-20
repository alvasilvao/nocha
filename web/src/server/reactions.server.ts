// Emoji reactions on messages: mine, one of each emoji per message, shown as chips under it. Only a
// reaction for now (maybe tags one day). They move to a new version of their message (postMessage).
// Server only.
import { stmt } from './db.server'

/** One emoji (with its modifiers and joiners), nothing else: what the picker and the phone's emoji keyboard give. */
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}#*0-9]|\u200D|\uFE0F|\u20E3)+$/u
export const isEmoji = (s: unknown): s is string =>
  typeof s === 'string' && s.length <= 16 && EMOJI.test(s) && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(s)

/** Adds the reaction (on: true), takes it away (false), or toggles it (undefined). Returns whether it's there now. */
export function setReaction(messageId: number, emoji: string, on?: boolean) {
  if (!isEmoji(emoji)) throw new Error('Not an emoji')
  const m = stmt('SELECT id, channel_id FROM messages WHERE id = ? AND hidden_at IS NULL').get(messageId) as
    | { id: number; channel_id: string }
    | undefined
  if (!m) throw new Error('No such message')
  const has = !!stmt('SELECT 1 FROM reactions WHERE message_id = ? AND emoji = ?', true).get(messageId, emoji)
  const want = on ?? !has
  if (want && !has) stmt('INSERT INTO reactions (message_id, emoji, created_at) VALUES (?, ?, ?)').run(messageId, emoji, Date.now())
  if (!want && has) stmt('DELETE FROM reactions WHERE message_id = ? AND emoji = ?').run(messageId, emoji)
  return { on: want, channelId: m.channel_id }
}

/** Every message's reactions, in the order they were added. (A small table: read once per page.) */
export function allReactions() {
  const out = new Map<number, string[]>()
  for (const r of stmt('SELECT message_id, emoji FROM reactions ORDER BY created_at, rowid').all() as {
    message_id: number
    emoji: string
  }[]) {
    const list = out.get(r.message_id)
    if (list) list.push(r.emoji)
    else out.set(r.message_id, [r.emoji])
  }
  return out
}
