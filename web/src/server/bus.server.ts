// The event bus that pushes "something changed" to open pages (/api/events). Server only.
// Its own module so that messages, notes and feeds can all use it without importing each other.
import { EventEmitter } from 'node:events'

const g = globalThis as unknown as { __nochaBus?: EventEmitter }
export const bus = (g.__nochaBus ??= new EventEmitter().setMaxListeners(100))
const lastNotified = new Map<string, number>()
export const notify = (channel: string) => {
  lastNotified.set(channel, Date.now())
  bus.emit('change', { channel })
}
/** Whether pages were told about this channel in the last `ms` (so a change isn't announced twice). */
export const notifiedWithin = (channel: string, ms: number) => Date.now() - (lastNotified.get(channel) ?? 0) < ms
