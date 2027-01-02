// Recent: a filter on All notes and each folder (components/RecentRows.tsx), and shorter on Search and in the quick switcher: the notes I opened last (Opened), and those someone else
// changed last (Updated). New in notes (notes-new.server.ts) is what I haven't seen yet, and empties as I
// see it; this is only a way back to a note, seen or not. Server only.
import { notify } from './bus.server'
import { stmt, sqlLength } from './db.server'
import { currentMessageId } from './todos.server'
import { nameNow } from './note-moves.server'
import { changeLines } from './notes-new.server'
import type { NoteChange } from './note-changes.server'
import { refresh } from './notes.server'
import { postNoteOfThreadNote } from './thread-notes.server'
import { hm, shortWhen, ymd } from '#/lib/dates'

/** How many each list holds on Search and in the switcher. */
const LISTED = 20
/** And on the page. */
const ON_PAGE = 200
/** How many opened notes are remembered, some gone since: more than the page has, for a folder I'm seldom in. */
const KEPT = 2000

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

/** Whether a note is in a folder, or in one inside it ('' is the top: every note). */
const isIn = (id: string, folder: string) => !folder || id.startsWith(`${folder}/`)

/** The notes I opened last, newest first; a deleted one isn't listed, and is back if it's restored. */
function opened(limit: number, folder = '') {
  const notes = refresh()
  const rows = stmt('SELECT note_id AS id, opened_at AS at FROM note_opened ORDER BY opened_at DESC, rowid DESC').all() as { id: string; at: number }[]
  return rows.filter((r) => isIn(r.id, folder) && notes.has(r.id)).slice(0, limit)
}

/**
 * The last change to each note by someone else, newest first. Not Nocha's own upkeep (links, aliases,
 * to-dos moved), nor a note only moved, nor Archive/, nor a thread's note (its answers are in Threads).
 */
function updated(limit: number, folder = '') {
  const notes = refresh()
  const found = new Map<string, NoteChange>()
  const under = folder && `${folder}/`
  const rows = stmt(
    `SELECT id, note_id AS noteId, author, via, at, summary FROM note_changes
     WHERE author NOT IN ('me', 'nocha') AND via != 'tidy' AND summary != 'deleted' AND summary NOT LIKE 'moved from %'
       AND substr(note_id, 1, ?) = ?
     ORDER BY at DESC, id DESC LIMIT 2000`,
  ).all(sqlLength(under), under) as NoteChange[]
  for (const c of rows) {
    if (found.has(c.noteId) || !notes.has(c.noteId) || c.noteId.startsWith('Archive/') || postNoteOfThreadNote(c.noteId) !== null) continue
    found.set(c.noteId, c)
    if (found.size === limit) break
  }
  return [...found.values()]
}

/** Both lists, for the switcher and Search. */
export async function recentNotes(): Promise<RecentNotes> {
  const changes = updated(LISTED)
  const lines = await changeLines(changes)
  return {
    opened: opened(LISTED).map((r) => r.id),
    updated: changes.map((c, i) => ({
      id: c.noteId,
      // A narrow row: "Scout", not "🔭 Scout"; "Outside", not "Outside Nocha".
      who: c.author === 'outside' ? 'Outside' : lines[i].who.replace(/^[^\p{L}\p{N}]+/u, '') || lines[i].who,
      when: shortWhen(c.at),
    })),
  }
}

export type RecentItem = {
  id: string
  title: string
  folder: string
  day: string // YYYY-MM-DD it was opened or changed
  time: string // HH:MM
  excerpt: string
  /** Updated: who changed it ("🔭 Scout"), and what. */
  who?: string
  summary?: string
}

/** One of the lists, whole, for All notes or a folder filtered: of every note, or of those anywhere in a folder (its path). */
export async function recentPage(list: 'opened' | 'updated', folder = ''): Promise<RecentItem[]> {
  const notes = refresh()
  const item = (id: string, at: number): RecentItem => {
    const { title, folder, excerpt } = notes.get(id)!
    const d = new Date(at)
    return { id, title, folder, excerpt, day: ymd(d), time: hm(d) }
  }
  if (list === 'opened') return opened(ON_PAGE, folder).map((r) => item(r.id, r.at))
  const changes = updated(ON_PAGE, folder)
  const lines = await changeLines(changes)
  return changes.map((c, i) => ({ ...item(c.noteId, c.at), who: lines[i].who, summary: c.summary }))
}
