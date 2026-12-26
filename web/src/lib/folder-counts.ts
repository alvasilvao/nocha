// How many notes are in each folder, the folders in it included: counted once for a list of notes. A page asks for
// every folder it shows, each time it draws (each letter typed in the explorer's box).
import type { NoteRef } from '#/lib/note-links'

const kept = new WeakMap<readonly NoteRef[], Map<string, number>>()

function countsOf(notes: readonly NoteRef[]) {
  let counts = kept.get(notes)
  if (!counts) {
    kept.set(notes, (counts = new Map()))
    for (const n of notes)
      for (let f = n.folder; f; f = f.slice(0, Math.max(0, f.lastIndexOf('/')))) counts.set(f, (counts.get(f) ?? 0) + 1)
  }
  return counts
}

export const notesIn = (folder: string, notes: readonly NoteRef[]) => countsOf(notes).get(folder) ?? 0
