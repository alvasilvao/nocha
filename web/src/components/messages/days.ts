// Messages in days, and which follow one by the same author.
import type { Message } from '#/functions/messages'

/** Posts by the same author this close together read as one: no second avatar or name. */
const GROUP_MS = 5 * 60_000
export const continues = (prev: Message | undefined, m: Message) =>
  !!prev && prev.author === m.author && prev.day === m.day && m.createdAt - prev.createdAt < GROUP_MS

/**
 * Where a post sits among its day's. `title`: a day of the Journal is led by its day, unless something else is that
 * day's first post. `rule`: a line above an entry that follows another. `compact`: it follows the same author's message.
 */
export type Place = { title?: string; rule: boolean; compact: boolean }

/** `prev`: the post above it that day. `apart`: something is drawn between the two. */
export const placeIn = (prev: Message | undefined, m: Message, apart = false): Place => ({
  title: m.look === 'day' && !prev ? m.day : undefined,
  rule: m.look === 'entry' && !!prev && !apart,
  // Only a message has a byline to share: an entry or a day of the Journal above it doesn't.
  compact: m.look === 'chat' && prev?.look === 'chat' && !apart && continues(prev, m),
})

/** Messages in days, for a day pill (DayDivider) on top of each. */
export function byDay<M extends Message>(messages: M[]) {
  const days: { day: string; messages: M[] }[] = []
  for (const m of messages) {
    if (days.at(-1)?.day !== m.day) days.push({ day: m.day, messages: [] })
    days.at(-1)!.messages.push(m)
  }
  return days
}
