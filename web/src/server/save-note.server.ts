// "Save as note" on a message: its text as a note in Saved/, to keep, edit and file, with a `source`
// property back to where it came from. Server only.
import { linkLabel } from '#/lib/note-links'
import { stmt } from './db.server'
import { preview } from './markdown.server'
import { createNote, freeName } from './notes.server'

const FOLDER = 'Saved'

/** The message's first words as a file name (and a [[link]]) can have them. */
function titleOf(body: string) {
  const words = preview(body)
    .replace(/[\\/:*?"<>|#^[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 60)
    .replace(/^[. ]+|[. ]+$/g, '')
  return words || 'Saved message'
}

/** Returns the new note's id. */
export function saveAsNote(messageId: number) {
  const m = stmt('SELECT id, body, note_id FROM messages WHERE id = ?').get(messageId) as
    | { id: number; body: string; note_id: string | null }
    | undefined
  if (!m) throw new Error('No such message')
  // A post that's a note is linked as one, which Obsidian follows too; any other by its address.
  const source = m.note_id ? `[[${m.note_id}|${linkLabel(m.note_id)}]]` : `/messages/${m.id}`
  return createNote(freeName(FOLDER, titleOf(m.body)), `---\nsource: ${JSON.stringify(source)}\n---\n\n${m.body.trim()}\n`)
}
