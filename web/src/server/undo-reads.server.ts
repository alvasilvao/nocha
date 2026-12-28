// Undo in Catch up and New in notes: what a Mark read (or seen, or all) changed is kept under a key the
// page made with it, and put back as it was: read cursors, threads, reminders, notifications, and the
// versions of notes I'd seen. What changed again since (read further elsewhere) is left alone. Server only.
import { notify } from './bus.server'
import { db, stmt } from './db.server'
import { NOTIFICATIONS } from './notifications.server'
import { markSent, sentResult } from './once.server'

/** How long a mark can be undone: longer than its toast or its pass through the cards lasts, offline too. */
const KEEP_MS = 7 * 86_400_000
/** Kept with the changes sent (once.server.ts), under names of its own. */
const PREFIX = 'undo-reads:'

type Reminder = { message_id: number; due_at: number; fired_at: number | null; created_at: number }
type Seen = { hash: string; body: string; seen_at: number }
type PostRead = { message_id: number; read: number }
/** A cursor's channel or thread, where it was (null: none yet) and where the mark put it. */
type Moved<K> = [id: K, from: number | null, to: number]
type Changed = {
  channels: Moved<string>[]
  /** Posts marked by themselves (post_reads) that the mark took over; none: kept by an older version. */
  posts?: PostRead[]
  threads: Moved<number>[]
  reminders: Reminder[]
  notifications: [id: number, readAt: number][]
  notes: { id: string; to: string; from: Seen | null }[]
}

const channelCursors = () => new Map(stmt('SELECT channel_id, last_read_id FROM reads').raw().all() as [string, number][])
const postReads = () => stmt('SELECT message_id, read FROM post_reads').all() as PostRead[]
const threadCursors = () => new Map(stmt('SELECT thread_id, last_read_id FROM thread_reads').raw().all() as [number, number][])
const reminders = () => stmt('SELECT message_id, due_at, fired_at, created_at FROM reminders').all() as Reminder[]
const seenOf = (id: string) => stmt('SELECT hash, body, seen_at FROM note_seen WHERE note_id = ?').get(id) as Seen | undefined

function moved<K>(was: Map<K, number>, now: Map<K, number>): Moved<K>[] {
  return [...now].filter(([id, to]) => was.get(id) !== to).map(([id, to]) => [id, was.get(id) ?? null, to])
}

/**
 * Makes `change`, keeping what it marked read under `key` (none: just makes it). `noteIds`: the notes
 * it marks seen. One mark may be several changes with the same key, or one sent twice: they add up.
 */
export function undoable(key: string | undefined, change: () => void, noteIds: string[] = []) {
  if (!key) return change()
  db.transaction(() => {
    const was = {
      channels: channelCursors(),
      posts: postReads(),
      threads: threadCursors(),
      reminders: reminders(),
      unread: stmt('SELECT id FROM notifications WHERE read_at IS NULL').raw().all() as [number][],
      notes: new Map(noteIds.map((id) => [id, seenOf(id)])),
    }
    change()
    const left = new Set(reminders().map((r) => r.message_id))
    const own = new Set(postReads().map((p) => p.message_id))
    const readAt = stmt('SELECT read_at FROM notifications WHERE id = ?')
    const before = sentResult(PREFIX + key) as Changed | undefined
    const changed: Changed = {
      channels: [...(before?.channels ?? []), ...moved(was.channels, channelCursors())],
      posts: [...(before?.posts ?? []), ...was.posts.filter((p) => !own.has(p.message_id))],
      threads: [...(before?.threads ?? []), ...moved(was.threads, threadCursors())],
      reminders: [...(before?.reminders ?? []), ...was.reminders.filter((r) => !left.has(r.message_id))],
      notifications: [
        ...(before?.notifications ?? []),
        ...was.unread.flatMap(([id]): [number, number][] => {
          const at = (readAt.get(id) as { read_at: number | null } | undefined)?.read_at
          return at ? [[id, at]] : []
        }),
      ],
      notes: [
        ...(before?.notes ?? []),
        ...[...was.notes].flatMap(([id, from]) => {
          const to = seenOf(id)?.hash
          return to !== undefined && to !== from?.hash ? [{ id, to, from: from ?? null }] : []
        }),
      ],
    }
    stmt(`DELETE FROM sent_changes WHERE key LIKE '${PREFIX}%' AND at < ?`).run(Date.now() - KEEP_MS)
    markSent(PREFIX + key, changed)
  })()
}

/** Puts back what the mark with this key changed. False if it isn't known (any more). */
export function undoReads(key: string) {
  const c = sentResult(PREFIX + key) as Changed | undefined
  if (!c) return false
  const back = <K>(table: 'reads' | 'thread_reads', col: 'channel_id' | 'thread_id', [id, from, to]: Moved<K>) =>
    from === null
      ? stmt(`DELETE FROM ${table} WHERE ${col} = ? AND last_read_id = ?`).run(id, to)
      : stmt(`UPDATE ${table} SET last_read_id = ? WHERE ${col} = ? AND last_read_id = ?`).run(from, id, to)
  const touched = new Set<string>()
  const further = new Set<string>() // read further since: left alone
  db.transaction(() => {
    for (const m of c.channels) (back('reads', 'channel_id', m).changes ? touched : further).add(m[0])
    for (const p of c.posts ?? []) {
      const channel = stmt('SELECT channel_id FROM messages WHERE id = ?', true).get(p.message_id) as string | undefined
      if (!channel || (further.has(channel) && !touched.has(channel))) continue
      stmt('INSERT OR IGNORE INTO post_reads (message_id, read) VALUES (?, ?)').run(p.message_id, p.read)
      touched.add(channel)
    }
    for (const m of c.threads) back('thread_reads', 'thread_id', m)
    for (const r of c.reminders) {
      // On the post's new version, if it got one meanwhile. Its push went already (fired_at): not again.
      const id = (stmt('SELECT new_id FROM message_moves WHERE old_id = ?', true).get(r.message_id) as number | undefined) ?? r.message_id
      const channel = stmt('SELECT channel_id FROM messages WHERE id = ?', true).get(id) as string | undefined
      if (!channel) continue
      stmt('INSERT OR IGNORE INTO reminders (message_id, due_at, fired_at, created_at) VALUES (?, ?, ?, ?)').run(id, r.due_at, r.fired_at, r.created_at)
      touched.add(channel)
    }
    for (const [id, at] of c.notifications) stmt('UPDATE notifications SET read_at = NULL WHERE id = ? AND read_at = ?').run(id, at)
    for (const { id, to, from } of c.notes) {
      if (from) stmt('UPDATE note_seen SET hash = ?, body = ?, seen_at = ? WHERE note_id = ? AND hash = ?').run(from.hash, from.body, from.seen_at, id, to)
      else stmt('DELETE FROM note_seen WHERE note_id = ? AND hash = ?').run(id, to)
    }
  })()
  for (const id of touched) notify(id)
  if (c.notifications.length) notify(NOTIFICATIONS)
  if (c.notes.length) notify('notes')
  return true
}
