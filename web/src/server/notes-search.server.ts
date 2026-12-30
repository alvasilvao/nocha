// What note search looks in: each note's title, folder and text, folded (lower case, no accents),
// in a database of its own, state/notes-search.db. Before, every search folded every note's text,
// held in memory: a vault of 200,000 notes didn't fit.
//
// A cache, not data: rebuilt from the notes if it's gone (a note whose hash differs is written
// again), so it isn't in the backup (bin/nocha-backup dumps nocha.db only).
import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from './paths.server'

export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const FILE = path.join(ROOT, 'state', 'notes-search.db')

type Db = InstanceType<typeof Database>
const g = globalThis as { __notesSearch?: Db }

function db(): Db {
  if (g.__notesSearch) return g.__notesSearch
  fs.mkdirSync(path.dirname(FILE), { recursive: true })
  const d = new Database(FILE)
  d.pragma('journal_mode = WAL')
  // Losing the last writes in a crash only means those notes are folded again next start.
  d.pragma('synchronous = OFF')
  d.exec(`CREATE TABLE IF NOT EXISTS notes (
    id TEXT PRIMARY KEY,
    hash TEXT NOT NULL,
    title TEXT NOT NULL,
    folder TEXT NOT NULL,
    body TEXT NOT NULL
  ) WITHOUT ROWID`)
  g.__notesSearch = d
  return d
}

/** Each note's hash as last written here: a note whose hash still matches needn't be folded again. */
export function searchHashes(): Map<string, string> {
  const rows = db().prepare('SELECT id, hash FROM notes').all() as { id: string; hash: string }[]
  return new Map(rows.map((r) => [r.id, r.hash]))
}

/** Writes notes as they are now, and drops the gone ones, in one go. */
export function updateSearch(put: { id: string; hash: string; title: string; folder: string; body: string }[], gone: string[]) {
  if (!put.length && !gone.length) return
  const d = db()
  const ins = d.prepare(
    `INSERT INTO notes (id, hash, title, folder, body) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET hash = excluded.hash, title = excluded.title, folder = excluded.folder, body = excluded.body`,
  )
  const del = d.prepare('DELETE FROM notes WHERE id = ?')
  d.transaction(() => {
    for (const n of put) ins.run(n.id, n.hash, fold(n.title), fold(n.folder), fold(n.body))
    for (const id of gone) del.run(id)
  })()
}

/**
 * Notes with every word in their title, folder or text (words already folded), and a score: 100
 * for each word in the title, plus how often each is in the text (at most 20 a word).
 */
export function matchNotes(words: string[]): { id: string; score: number }[] {
  if (!words.length) return []
  const where = words.map(() => '(instr(title, ?) > 0 OR instr(folder, ?) > 0 OR instr(body, ?) > 0)').join(' AND ')
  const score = words
    .map(() => "(CASE WHEN instr(title, ?) > 0 THEN 100 ELSE 0 END + min(20, (length(body) - length(replace(body, ?, ''))) / length(?)))")
    .join(' + ')
  // Bound in order: the score's three per word, then the WHERE's three per word (all the word itself).
  const three = words.flatMap((w) => [w, w, w])
  return db()
    .prepare(`SELECT id, ${score} AS score FROM notes WHERE ${where}`)
    .all(...three, ...three) as { id: string; score: number }[]
}

/** Notes with any of these in their text (already folded), maybe inside a word. */
export function notesSaying(names: string[]): string[] {
  if (!names.length) return []
  return (db().prepare(`SELECT id FROM notes WHERE ${names.map(() => 'instr(body, ?) > 0').join(' OR ')}`).all(...names) as { id: string }[]).map((r) => r.id)
}
