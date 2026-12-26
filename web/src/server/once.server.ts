// A change the page sends again because the answer never came (the connection dropped, the app was closed) is made
// once: each carries a key, made with it, and what the first one answered is given again. Server only.
import { stmt } from '#/server/db.server'

/** How long a key is known: longer than a phone is likely to hold on to something unsent. */
const KEEP_MS = 60 * 86_400_000

const running = new Map<string, Promise<unknown>>()

/** A key from a request, or undefined for a page from before there were any (then nothing is remembered). */
export const keyFrom = (v: unknown) => (typeof v === 'string' && /^[\w-]{8,64}$/.test(v) ? v : undefined)

const known = (key: string) => stmt('SELECT result FROM sent_changes WHERE key = ?', true).get(key) as string | undefined

/** What was kept with this key (markSent), or undefined. */
export const sentResult = (key: string): unknown => {
  const had = known(key)
  return had === undefined ? undefined : JSON.parse(had)
}

export const wasSent = (key: string | undefined) => !!key && known(key) !== undefined

export function markSent(key: string | undefined, result: unknown = null) {
  if (!key) return
  stmt('DELETE FROM sent_changes WHERE at < ?').run(Date.now() - KEEP_MS)
  stmt('INSERT OR REPLACE INTO sent_changes (key, at, result) VALUES (?, ?, ?)').run(key, Date.now(), JSON.stringify(result ?? null))
}

/** Runs `change` unless it was made before with this key. One that throws, or answers ok: false, wasn't made. */
export async function once<T>(key: string | undefined, change: () => T | Promise<T>): Promise<T> {
  if (!key) return change()
  const had = known(key)
  if (had !== undefined) return JSON.parse(had) as T
  const now = running.get(key)
  if (now) return now as Promise<T>
  const run = (async () => {
    const r = await change()
    if ((r as { ok?: unknown } | null)?.ok !== false) markSent(key, r)
    return r
  })()
  running.set(key, run)
  try {
    return await run
  } finally {
    running.delete(key)
  }
}
