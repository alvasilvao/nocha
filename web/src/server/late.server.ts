// A change sent long after it was asked for: it waited in a phone's outbox (src/lib/outbox.ts) while
// Nocha couldn't be reached. "Mark all read" then means what was there when I tapped, not what came
// since. Server only.

/** Sent this long after it was asked for, it waited: what came since is left alone. */
export const LATE_MS = 60_000

/** SQL: when a message (`m`, or the given alias) was stored, as the cutoff compares it. */
export const storedAt = (alias = 'm') => `COALESCE(${alias}.stored_at, ${alias}.created_at)`

/** The time to stop at for a change asked for `at` (the outbox's time), or undefined if it wasn't late. */
export const lateCutoff = (at: unknown, now = Date.now()): number | undefined =>
  typeof at === 'number' && Number.isSafeInteger(at) && now - at > LATE_MS ? at : undefined
