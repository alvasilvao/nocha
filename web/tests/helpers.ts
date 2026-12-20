import fs from 'node:fs'
import path from 'node:path'
import { NOTES_DIR, refresh } from '#/server/notes.server'

// Each file vault() writes gets a later mtime than the last. Removed and written again within one
// tick of the kernel's coarse clock, a note of the same size can come back with the same inode and
// mtime, and the index (notes.server.ts refresh) rightly skips it as unchanged: tests failed that way
// on a fast, idle machine ("[ ]" → "[x]").
let lastMtime = 0

/** Empties the notes folder and writes these notes ({ 'Folder/Title': body }). */
export function vault(notes: Record<string, string>) {
  for (const f of fs.readdirSync(NOTES_DIR)) fs.rmSync(path.join(NOTES_DIR, f), { recursive: true, force: true })
  for (const [id, body] of Object.entries(notes)) {
    const file = path.join(NOTES_DIR, ...id.split('/')) + '.md'
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, body)
    lastMtime = Math.max(Date.now(), lastMtime + 10)
    fs.utimesSync(file, lastMtime / 1000, lastMtime / 1000)
  }
  refresh({ force: true }) // written behind the index's back: don't wait for the watcher
}

/** A note's text from its file, or null. */
export const read = (id: string) => {
  const file = path.join(NOTES_DIR, ...id.split('/')) + '.md'
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
}
