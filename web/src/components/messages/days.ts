// Messages in days, and which follow one by the same author.
import type { Message } from '#/functions/messages'

/** Posts by the same author this close together read as one: no second avatar or name. */
const GROUP_MS = 5 * 60_000
export const continues = (prev: Message | undefined, m: Message) =>
  !!prev && prev.author === m.author && prev.day === m.day && m.createdAt - prev.createdAt < GROUP_MS

/** Messages in days, for a day pill (DayDivider) on top of each. */
export function byDay(messages: Message[]) {
  const days: { day: string; messages: Message[] }[] = []
  for (const m of messages) {
    if (days.at(-1)?.day !== m.day) days.push({ day: m.day, messages: [] })
    days.at(-1)!.messages.push(m)
  }
  return days
}
