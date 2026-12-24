// Where Nocha renamed notes to, so what another device was still writing under the old name goes into the
// note (functions/notes.ts saveNoteBody), not into a draft nobody sees, and its old address leads to it
// (note-view.server.ts noteView). Server only.
import fs from 'node:fs'
import { db, stmt } from '#/server/db.server'
import { fileOf } from '#/server/notes-index.server'
import { noteSlug } from '#/lib/note-links'

/** A note deleted, or made, under this name: what was here before has nothing to do with it. */
export const forgetMove = (id: string) => void stmt('DELETE FROM note_moves WHERE from_id = ?').run(id)

export const recordMoves = db.transaction((moves: { from: string; to: string }[]) => {
  for (const { from, to } of moves) {
    // Renamed twice: the first name leads to the last one.
    stmt('UPDATE note_moves SET to_id = ? WHERE to_id = ?').run(to, from)
    stmt('INSERT OR REPLACE INTO note_moves (from_id, to_id) VALUES (?, ?)').run(from, to)
    forgetMove(to)
  }
})

/** The note's name now, if Nocha renamed it; `id` itself if it's still there, or nothing is known of it. */
export function nameNow(id: string) {
  if (fs.existsSync(fileOf(id))) return id
  const to = stmt('SELECT to_id FROM note_moves WHERE from_id = ?', true).get(id) as string | undefined
  return to && fs.existsSync(fileOf(to)) ? to : id
}

/** The name now of a note Nocha renamed, by its old address (noteSlug); the last one renamed if several had it. */
export function movedFrom(slug: string) {
  const want = noteSlug(slug)
  const rows = stmt('SELECT from_id, to_id FROM note_moves ORDER BY rowid DESC').all() as { from_id: string; to_id: string }[]
  return rows.find((r) => noteSlug(r.from_id) === want && fs.existsSync(fileOf(r.to_id)))?.to_id
}
