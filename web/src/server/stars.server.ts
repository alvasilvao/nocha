// The side panel's order: Starred on top (channels, folders and notes, in the order dragged), then
// the channels, oldest first until you drag them or move one to the top. Server only.
import { db, stmt } from '#/server/db.server'

export type StarKind = 'channel' | 'folder' | 'note'
export type Star = { kind: StarKind; ref: string }

export const STAR_KINDS: readonly StarKind[] = ['channel', 'folder', 'note']

/** Placed channels by position, then any made since (no position yet) by age. */
export const CHANNEL_ORDER = 'c.position IS NULL, c.position, c.created_at, c.rowid'

export const stars = () => stmt('SELECT kind, ref FROM stars ORDER BY position').all() as Star[]

/** Stars an item (at the end of Starred) or unstars it. */
export function setStar({ kind, ref }: Star, on: boolean) {
  if (on)
    stmt(
      `INSERT INTO stars (kind, ref, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM stars))
       ON CONFLICT DO NOTHING`,
    ).run(kind, ref)
  else stmt('DELETE FROM stars WHERE kind = ? AND ref = ?').run(kind, ref)
}

/** Starred in this order; stars left out of the list keep their places after it. */
export const orderStars = db.transaction((order: Star[]) => {
  const rest = stars().filter((s) => !order.some((o) => o.kind === s.kind && o.ref === s.ref))
  const set = stmt('UPDATE stars SET position = ? WHERE kind = ? AND ref = ?')
  ;[...order, ...rest].forEach((s, i) => set.run(i + 1, s.kind, s.ref))
})

/** Channels in this order (ids); channels left out of the list keep their order after it. */
export const orderChannels = db.transaction((ids: string[]) => {
  const all = stmt(`SELECT c.id FROM channels c ORDER BY ${CHANNEL_ORDER}`, true).all() as string[]
  const known = ids.filter((id) => all.includes(id))
  const set = stmt('UPDATE channels SET position = ? WHERE id = ?')
  ;[...known, ...all.filter((id) => !known.includes(id))].forEach((id, i) => set.run(i + 1, id))
})

/** A note renamed or moved: its star follows it. */
export function renameNoteStar(from: string, to: string) {
  if (from === to) return
  stmt("DELETE FROM stars WHERE kind = 'note' AND ref = ?").run(to)
  stmt("UPDATE stars SET ref = ? WHERE kind = 'note' AND ref = ?").run(to, from)
}

/** A folder renamed or moved: its star, and the stars of the folders and notes inside, follow it. */
export const renameFolderStars = db.transaction((from: string, to: string) => {
  if (from === to) return
  const inside = stmt("SELECT kind, ref FROM stars WHERE kind IN ('folder', 'note') AND (ref = ? OR substr(ref, 1, ?) = ?)")
    .all(from, from.length + 1, from + '/') as Star[]
  for (const s of inside) {
    const ref = to + s.ref.slice(from.length)
    stmt('DELETE FROM stars WHERE kind = ? AND ref = ?').run(s.kind, ref)
    stmt('UPDATE stars SET ref = ? WHERE kind = ? AND ref = ?').run(ref, s.kind, s.ref)
  }
})

/** A star as it was, to put back when a delete is undone. */
export type DroppedStar = Star & { position: number }

/** A note deleted: unstarred. Returns what was dropped. */
export const dropNoteStar = (id: string) =>
  stmt("DELETE FROM stars WHERE kind = 'note' AND ref = ? RETURNING kind, ref, position").all(id) as DroppedStar[]

/** A folder deleted: it and everything inside unstarred. Returns what was dropped. */
export const dropFolderStars = (folder: string) =>
  stmt("DELETE FROM stars WHERE kind IN ('folder', 'note') AND (ref = ? OR substr(ref, 1, ?) = ?) RETURNING kind, ref, position").all(
    folder,
    folder.length + 1,
    folder + '/',
  ) as DroppedStar[]

export function restoreStars(dropped: DroppedStar[]) {
  for (const s of dropped)
    stmt('INSERT INTO stars (kind, ref, position) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').run(s.kind, s.ref, s.position)
}
