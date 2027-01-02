// Notes' reminders follow their notes (notes.server.ts), as stars do. Setting and firing them is in
// reminders.server.ts. Server only.
import { db, stmt, sqlLength } from '#/server/db.server'

/** A note made under this name: a reminder left by a deleted one isn't its. */
export const dropNoteReminder = (id: string) => void stmt('DELETE FROM note_reminders WHERE note_id = ?').run(id)

/** A note renamed or moved: its reminder follows it. */
export function renameNoteReminder(from: string, to: string) {
  if (from === to) return
  dropNoteReminder(to)
  stmt('UPDATE note_reminders SET note_id = ? WHERE note_id = ?').run(to, from)
}

/** A folder renamed or moved: the reminders of the notes inside follow it. */
export const renameFolderReminders = db.transaction((from: string, to: string) => {
  const inside = stmt('SELECT note_id FROM note_reminders WHERE substr(note_id, 1, ?) = ?', true).all(sqlLength(from) + 1, from + '/') as string[]
  for (const id of inside) renameNoteReminder(id, to + id.slice(from.length))
})
