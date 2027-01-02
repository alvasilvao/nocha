// Where notes I opened (recent-notes.server.ts) went when they're renamed: apart, as the notes' own modules use it. Server only.
import { db, stmt, sqlLength } from './db.server'

/** The notes I opened, by id, each with its place (0: the last one opened). */
export const openedOrder = () =>
  new Map((stmt('SELECT note_id FROM note_opened ORDER BY opened_at DESC, rowid DESC', true).all() as string[]).map((id, i) => [id, i]))

/** A note renamed or moved keeps its place. */
export function renameOpened(from: string, to: string) {
  if (from !== to) stmt('UPDATE OR REPLACE note_opened SET note_id = ? WHERE note_id = ?').run(to, from)
}

/** A folder renamed or moved: the notes in it keep theirs. */
export const renameFolderOpened = db.transaction((from: string, to: string) => {
  const inside = stmt('SELECT note_id FROM note_opened WHERE substr(note_id, 1, ?) = ?', true).all(sqlLength(from) + 1, from + '/') as string[]
  for (const id of inside) renameOpened(id, to + id.slice(from.length))
})
