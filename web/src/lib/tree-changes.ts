// The notes tree's notes, sent again as what changed (server/notes-tree.server.ts, routes/__root.tsx): every
// note's name is megabytes in a big vault, and one new note changes the list.
import type { NoteRef } from '#/lib/note-links'

export type NotesChange = { added: NoteRef[]; gone: string[] }

/** What makes the list of notes with these ids the one now; null if it's not only notes gone and notes added at its end. */
export function notesChange(was: readonly string[], now: readonly NoteRef[]): NotesChange | null {
  const ids = new Set(now.map((n) => n.id))
  const gone: string[] = []
  let kept = 0
  for (const id of was) {
    if (!ids.has(id)) gone.push(id)
    else if (now[kept++].id !== id) return null
  }
  return { added: now.slice(kept), gone }
}

/** The list now. The same one if no note came or went, so what's worked out from it is kept. */
export function changeNotes(was: NoteRef[], { added, gone }: NotesChange): NoteRef[] {
  if (!added.length && !gone.length) return was
  const left = new Set(gone)
  return [...was.filter((n) => !left.has(n.id)), ...added]
}
