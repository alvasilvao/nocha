// Where notes I opened (recent-notes.server.ts) went when they're renamed: apart, as the notes' own modules use it. Server only.
import { db, stmt } from './db.server'

/** A note renamed or moved keeps its place. */
export function renameOpened(from: string, to: string) {
  if (from !== to) stmt('UPDATE OR REPLACE note_opened SET note_id = ? WHERE note_id = ?').run(to, from)
}

/** A folder renamed or moved: the notes in it keep theirs. */
export const renameFolderOpened = db.transaction((from: string, to: string) => {
  const inside = stmt('SELECT note_id FROM note_opened WHERE substr(note_id, 1, ?) = ?', true).all(from.length + 1, from + '/') as string[]
  for (const id of inside) renameOpened(id, to + id.slice(from.length))
})
