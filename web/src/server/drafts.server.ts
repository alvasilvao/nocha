// Drafts: a reply typed in a thread and not sent yet, one per thread, in the database so every
// device has it (the reply box, Drafts in the sidebar, the Drafts page). The reply box saves it as
// you type; sending the reply, or emptying the box, removes it. It follows the post to a new
// version (postMessage). Server only.
import { notify } from './bus.server'
import { db, stmt } from './db.server'
import { postTitle } from './post-title.server'

/** The longest draft (as the longest reply). */
const MAX_DRAFT = 20_000

/** A post's id as it is now: a new version of the post replaces the old id (message_moves). */
const currentId = (id: number) => (stmt('SELECT new_id FROM message_moves WHERE old_id = ?', true).get(id) as number | undefined) ?? id

/**
 * Saves the draft reply in a post's thread; empty (or only spaces) removes it. Pages are told only
 * when the thread gains or loses its draft (the sidebar's count), not on every keystroke.
 * Returns the post's current id.
 */
export function saveDraft(postId: number, body: string) {
  const id = currentId(postId)
  const post = stmt('SELECT channel_id, thread_id, hidden_at FROM messages WHERE id = ?').get(id) as
    | { channel_id: string; thread_id: number | null; hidden_at: number | null }
    | undefined
  if (!post || post.hidden_at !== null) throw new Error('That post is gone')
  if (post.thread_id !== null) throw new Error('A reply has no thread')
  if (body.length > MAX_DRAFT) throw new Error('Too long')
  const had = stmt('SELECT 1 FROM drafts WHERE thread_id = ?', true).get(id) !== undefined
  const has = body.trim() !== ''
  if (has)
    stmt(
      `INSERT INTO drafts (thread_id, body, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(thread_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    ).run(id, body, Date.now())
  else stmt('DELETE FROM drafts WHERE thread_id = ?').run(id)
  if (had !== has) notify(post.channel_id)
  return id
}

/** The draft reply in a post's thread (sending the reply removes it). */
export function clearDraft(postId: number) {
  const r = stmt('DELETE FROM drafts WHERE thread_id = ?').run(currentId(postId))
  return r.changes > 0
}

/** A draft as removed, so it can be put back (Undo). */
export type RemovedDraft = { postId: number; body: string; updatedAt: number }

/**
 * Deletes the drafts in these threads, or every draft when no ids are given (the Drafts page's
 * Delete and Delete all). Returns what was removed, for Undo; pages hear of it (the sidebar's count).
 */
export function removeDrafts(postIds?: number[]): RemovedDraft[] {
  const rows = (
    postIds
      ? postIds.map((p) => {
          const id = currentId(p)
          const d = stmt('SELECT body, updated_at AS updatedAt FROM drafts WHERE thread_id = ?').get(id) as
            | { body: string; updatedAt: number }
            | undefined
          return d ? { postId: id, ...d } : null
        })
      : (stmt('SELECT thread_id AS postId, body, updated_at AS updatedAt FROM drafts').all() as RemovedDraft[])
  ).filter((d): d is RemovedDraft => d !== null)
  if (rows.length === 0) return []
  const del = stmt('DELETE FROM drafts WHERE thread_id = ?')
  db.transaction(() => rows.forEach((d) => del.run(d.postId)))()
  notifyChannelsOf(rows.map((d) => d.postId))
  return rows
}

/**
 * Puts removed drafts back, with their old time (so they keep their place on the Drafts page). A
 * thread that has a draft again by now keeps the newer one. Returns how many came back.
 */
export function restoreDrafts(rows: RemovedDraft[]) {
  const put = stmt('INSERT OR IGNORE INTO drafts (thread_id, body, updated_at) VALUES (?, ?, ?)')
  const back: number[] = []
  db.transaction(() => {
    for (const d of rows) {
      const id = currentId(d.postId)
      const post = stmt('SELECT hidden_at FROM messages WHERE id = ?').get(id) as { hidden_at: number | null } | undefined
      if (!post || post.hidden_at !== null || d.body.trim() === '' || d.body.length > MAX_DRAFT) continue
      if (put.run(id, d.body, d.updatedAt).changes > 0) back.push(id)
    }
  })()
  notifyChannelsOf(back)
  return back.length
}

/** Tells the pages of the channels these posts are in. */
function notifyChannelsOf(postIds: number[]) {
  const channels = new Set<string>()
  for (const id of postIds) {
    const c = stmt('SELECT channel_id FROM messages WHERE id = ?', true).get(id) as string | undefined
    if (c) channels.add(c)
  }
  channels.forEach((c) => notify(c))
}

/** A post's draft reply, or null. */
export const draftOf = (postId: number) =>
  (stmt('SELECT body, updated_at AS updatedAt FROM drafts WHERE thread_id = ?').get(currentId(postId)) as
    | { body: string; updatedAt: number }
    | undefined) ?? null

/** SQL: draft `d` is on a post that's still shown. */
const VISIBLE = `EXISTS (SELECT 1 FROM messages p WHERE p.id = d.thread_id AND p.hidden_at IS NULL)`

/** How many threads have a draft: the sidebar's Drafts row. */
export const draftCount = () => stmt(`SELECT COUNT(*) FROM drafts d WHERE ${VISIBLE}`, true).get() as number

/** Every draft reply by post id (for the Threads page). */
export const allDrafts = () =>
  new Map((stmt('SELECT thread_id, body FROM drafts').all() as { thread_id: number; body: string }[]).map((d) => [d.thread_id, d.body]))

export type DraftRow = {
  postId: number
  channel: { id: string; name: string; icon: string }
  title: string // postTitle
  body: string
  updatedAt: number
}

/** The Drafts page: every draft on a post still shown, the latest first. */
export function listDrafts(): DraftRow[] {
  const rows = stmt(
      `SELECT d.thread_id AS postId, d.body, d.updated_at AS updatedAt, p.body AS postBody, c.id AS channelId, c.name, c.icon, c.label
       FROM drafts d JOIN messages p ON p.id = d.thread_id JOIN channels c ON c.id = p.channel_id
       WHERE p.hidden_at IS NULL ORDER BY d.updated_at DESC`,
    )
    .all() as { postId: number; body: string; updatedAt: number; postBody: string; channelId: string; name: string; icon: string; label: string }[]
  return rows.map((r) => ({
    postId: r.postId,
    channel: { id: r.channelId, name: r.name, icon: r.icon },
    title: postTitle(r.postBody, r),
    body: r.body,
    updatedAt: r.updatedAt,
  }))
}
