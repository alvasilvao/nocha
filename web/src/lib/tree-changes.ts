// The notes tree's notes, sent again as what changed (server/notes-tree.server.ts, routes/__root.tsx): every
// note's name is megabytes in a big vault, and one new note changes the list.
import type { NoteRef } from '#/lib/note-links'

export type NotesChange = { added: NoteRef[]; gone: string[]; /** Still there, with other aliases. */ renamed?: NoteRef[] }

const aliasesIn = (n: NoteRef) => n.aliases?.join('\n') ?? ''

/** What makes this list of notes the one now; null if it's not only notes gone and notes added at its end. */
export function notesChange(was: readonly NoteRef[], now: readonly NoteRef[]): NotesChange | null {
  const ids = new Set(now.map((n) => n.id))
  const gone: string[] = []
  const renamed: NoteRef[] = []
  let kept = 0
  for (const w of was) {
    if (!ids.has(w.id)) {
      gone.push(w.id)
      continue
    }
    const n = now[kept++]
    if (n.id !== w.id) return null
    if (aliasesIn(n) !== aliasesIn(w)) renamed.push(n)
  }
  return { added: now.slice(kept), gone, ...(renamed.length ? { renamed } : {}) }
}

/** The list now. The same one if no note came, went or got other aliases, so what's worked out from it is kept. */
export function changeNotes(was: NoteRef[], { added, gone, renamed = [] }: NotesChange): NoteRef[] {
  if (!added.length && !gone.length && !renamed.length) return was
  const left = new Set(gone)
  const other = new Map(renamed.map((n) => [n.id, n]))
  return [...was.filter((n) => !left.has(n.id)).map((n) => other.get(n.id) ?? n), ...added]
}
