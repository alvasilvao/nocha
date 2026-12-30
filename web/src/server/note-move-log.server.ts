// Which notes were renamed, and to what (note-moves.server.ts reads it). Apart from it, so what the index
// itself uses (note-changes.server.ts) can write here. Server only.
import { db, stmt } from '#/server/db.server'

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
