// Where notes were renamed to, in Nocha or outside it (note-changes.server.ts followMoves), so what another device was still writing under the old name goes into the
// note (functions/notes.ts saveNoteBody), not into a draft nobody sees, and its old address leads to it
// (note-view.server.ts noteView). The names are written in note-move-log.server.ts. Server only.
import fs from 'node:fs'
import { stmt } from '#/server/db.server'
import { fileOf } from '#/server/notes-index.server'
import { noteSlug } from '#/lib/note-links'

/** The note's name now, if it was renamed; `id` itself if it's still there, or nothing is known of it. */
export function nameNow(id: string) {
  if (fs.existsSync(fileOf(id))) return id
  const to = stmt('SELECT to_id FROM note_moves WHERE from_id = ?', true).get(id) as string | undefined
  return to && fs.existsSync(fileOf(to)) ? to : id
}

/** The name now of a renamed note, by its old address (noteSlug); the last one renamed if several had it. */
export function movedFrom(slug: string) {
  const want = noteSlug(slug)
  const rows = stmt('SELECT from_id, to_id FROM note_moves ORDER BY rowid DESC').all() as { from_id: string; to_id: string }[]
  return rows.find((r) => noteSlug(r.from_id) === want && fs.existsSync(fileOf(r.to_id)))?.to_id
}
