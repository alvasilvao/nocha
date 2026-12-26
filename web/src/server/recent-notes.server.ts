// Recent, in the side panel under the Journal: the notes I opened last (Opened), and those someone else
// changed last (Updated). New in notes (notes-new.server.ts) is what I haven't seen yet, and empties as I
// see it; this is only a way back to a note, seen or not. Server only.
import { notify } from './bus.server'
import { stmt } from './db.server'
import { currentMessageId } from './todos.server'
import { nameNow } from './note-moves.server'
import { changeLines } from './notes-new.server'
import type { NoteChange } from './note-changes.server'
import { refresh } from './notes.server'
import { postNoteOfThreadNote } from './thread-notes.server'
import { shortWhen } from '#/lib/dates'

/** How many each list holds; the panel shows the first few. */
const LISTED = 20
/** How many opened notes are remembered: more than are listed, as some may be gone. */
const KEPT = 200

export type UpdatedNote = { id: string; who: string; when: string }
export type RecentNotes = { opened: string[]; updated: UpdatedNote[] }

const newest = () => stmt('SELECT note_id FROM note_opened ORDER BY opened_at DESC, rowid DESC LIMIT 1', true).get() as string | undefined

/** I opened this note, or wrote in it. */
export function noteOpened(given: string) {
  const id = nameNow(given)
  if (!refresh().has(id)) return
  const was = newest()
  // Replaced, not updated: a new rowid settles two opened in the same millisecond.
  stmt('INSERT OR REPLACE INTO note_opened (note_id, opened_at) VALUES (?, ?)').run(id, Date.now())
  if (was === id) return // on top already (every autosave comes here): nothing to show
  stmt('DELETE FROM note_opened WHERE note_id NOT IN (SELECT note_id FROM note_opened ORDER BY opened_at DESC, rowid DESC LIMIT ?)').run(KEPT)
  notify('sidebar')
}

/** I opened this post, or its thread: its note, if it has one. */
export function postOpened(messageId: number) {
  const id = stmt('SELECT note_id FROM messages WHERE id = ?', true).get(currentMessageId(messageId)) as string | null | undefined
  if (id) noteOpened(id)
}

/** The notes I opened last, newest first; a deleted one isn't listed, and is back if it's restored. */
function opened() {
  const notes = refresh()
  const ids = stmt('SELECT note_id FROM note_opened ORDER BY opened_at DESC, rowid DESC', true).all() as string[]
  return ids.filter((id) => notes.has(id)).slice(0, LISTED)
}

/**
 * The last change to each note by someone else, newest first. Not Nocha's own upkeep (links, aliases,
 * to-dos moved), nor a note only moved, nor Archive/, nor a thread's note (its answers are in Threads).
 */
function updated() {
  const notes = refresh()
  const found = new Map<string, NoteChange>()
  const rows = stmt(
    `SELECT id, note_id AS noteId, author, via, at, summary FROM note_changes
     WHERE author NOT IN ('me', 'nocha') AND via != 'tidy' AND summary != 'deleted' AND summary NOT LIKE 'moved from %'
     ORDER BY at DESC, id DESC LIMIT 2000`,
  ).all() as NoteChange[]
  for (const c of rows) {
    if (found.has(c.noteId) || !notes.has(c.noteId) || c.noteId.startsWith('Archive/') || postNoteOfThreadNote(c.noteId) !== null) continue
    found.set(c.noteId, c)
    if (found.size === LISTED) break
  }
  return [...found.values()]
}

/** Both lists, for the side panel, the switcher and Search. */
export async function recentNotes(): Promise<RecentNotes> {
  const changes = updated()
  const lines = await changeLines(changes)
  return {
    opened: opened(),
    updated: changes.map((c, i) => ({
      id: c.noteId,
      // A narrow row: "Scout", not "🔭 Scout"; "Outside", not "Outside Nocha".
      who: c.author === 'outside' ? 'Outside' : lines[i].who.replace(/^[^\p{L}\p{N}]+/u, '') || lines[i].who,
      when: shortWhen(c.at),
    })),
  }
}
