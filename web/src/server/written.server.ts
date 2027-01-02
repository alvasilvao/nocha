// Counts what I write in notes, as I write it, for the Activity page (activity.server.ts reads it). Called where my
// words come in: the editor's saves, quick capture and dictation, to-dos. Server only.
import { ymd } from '#/lib/dates'
import { wordsAdded } from '#/lib/words'
import { db, stmt, sqlLength } from './db.server'

/** I changed a note from `before` to `after` (or only those lines of it). `pasted`: how many of the words were. */
export function wroteIn(noteId: string, before: string, after: string, pasted = 0, at = Date.now()) {
  if (before === after) return
  try {
    stmt(
      `INSERT INTO written (day, note_id, words, pasted, at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (day, note_id) DO UPDATE SET words = COALESCE(words, 0) + excluded.words, pasted = pasted + excluded.pasted, at = MAX(at, excluded.at)`,
    ).run(ymd(new Date(at)), noteId, wordsAdded(before, after), pasted, at)
  } catch (e) {
    // Never in the way of a save.
    console.error('activity: counting words failed:', e)
  }
}

/** A count of pasted words from a page, as a whole number that can't be absurd. */
export const checkPasted = (n: unknown) => (Number.isSafeInteger(n) ? Math.max(-1_000_000, Math.min(1_000_000, Number(n))) : 0)

/** A note renamed or moved: its days go with it, added to those of a note that had that name. */
export const renameWritten = db.transaction((from: string, to: string) => {
  if (from === to) return
  stmt(
    `INSERT INTO written (day, note_id, words, pasted, at) SELECT day, ?, words, pasted, at FROM written WHERE note_id = ?
     ON CONFLICT (day, note_id) DO UPDATE SET pasted = pasted + excluded.pasted, at = MAX(at, excluded.at),
       words = CASE WHEN words IS NULL THEN excluded.words ELSE words + COALESCE(excluded.words, 0) END`,
  ).run(to, from)
  stmt('DELETE FROM written WHERE note_id = ?').run(from)
})

/** A folder renamed or moved: the notes in it. */
export const renameFolderWritten = db.transaction((from: string, to: string) => {
  const inside = stmt('SELECT DISTINCT note_id FROM written WHERE substr(note_id, 1, ?) = ?', true).all(sqlLength(from) + 1, from + '/') as string[]
  for (const id of inside) renameWritten(id, to + id.slice(from.length))
})
