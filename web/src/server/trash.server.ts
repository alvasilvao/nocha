// The notes folder's .trash/ (Obsidian uses it too): what's in it, putting an item back, and emptying
// it. Nothing leaves it by itself. What Nocha deletes is also noted in the database (where it was, its
// stars, its posts), so it comes back as it was; anything else in there is placed by its name. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { notify } from '#/server/bus.server'
import { db, stmt } from '#/server/db.server'
import { claimMove } from '#/server/note-changes.server'
import { markChanged, NOTES_DIR, refresh } from '#/server/notes-index.server'
import { checkInVault } from '#/server/notes.server'
import { restoreStars } from '#/server/stars.server'
import type { DroppedStar } from '#/server/stars.server'

/** A post that was a note: kept so it gets its thread and reactions back. */
export type TrashedPost = { id: number; note_id: string; hidden_at: number | null }

export type TrashItem = {
  /** Its name in .trash/. */
  name: string
  kind: 'note' | 'folder' | 'file'
  /** Where it was, from the notes folder, without a note's ".md". */
  from: string
  deletedAt: number
}

type Row = { name: string; from_path: string; deleted_at: number; posts: string; stars: string }

const trashDir = () => path.join(NOTES_DIR, '.trash')
// A deleted item's folders are kept in its name, with this between them.
const SEP = ' ∕ '

/** Where `relative` (a note's id, a folder) goes in .trash/: its name there, free so far. */
export function trashName(relative: string, ext: string) {
  const dir = trashDir()
  fs.mkdirSync(dir, { recursive: true })
  let base = relative.replace(/\//g, SEP)
  // A name takes 255 bytes at most (where it was is kept whole in the database).
  while (Buffer.byteLength(base) > 240) base = [...base].slice(0, -1).join('')
  let name = base + ext
  for (let n = 2; fs.existsSync(path.join(dir, name)); n++) name = `${base} ${n}${ext}`
  return { name, file: path.join(dir, name) }
}

export function noteTrashed(name: string, from: string, posts: TrashedPost[], stars: DroppedStar[]) {
  stmt('INSERT OR REPLACE INTO trash (name, from_path, deleted_at, posts, stars) VALUES (?, ?, ?, ?, ?)').run(
    name,
    from,
    Date.now(),
    JSON.stringify(posts),
    JSON.stringify(stars),
  )
}

const rowOf = (name: string) => stmt('SELECT * FROM trash WHERE name = ?').get(name) as Row | undefined

function itemOf(name: string): TrashItem | null {
  // A name, never a path: what comes from the page stays inside .trash/.
  if (!name || name === '.' || name === '..' || name !== path.basename(name)) return null
  let st: fs.Stats
  try {
    st = fs.lstatSync(path.join(trashDir(), name))
  } catch {
    return null
  }
  const kind = st.isDirectory() ? 'folder' : name.endsWith('.md') ? 'note' : 'file'
  const row = rowOf(name)
  const guess = name.split(SEP).join('/')
  return {
    name,
    kind,
    from: row?.from_path ?? (kind === 'note' ? guess.slice(0, -3) : guess),
    // Not Nocha's: when it was moved there (a rename sets ctime, not mtime).
    deletedAt: row?.deleted_at ?? st.ctimeMs,
  }
}

/** Newest first. */
export function listTrash(): TrashItem[] {
  let names: string[]
  try {
    names = fs.readdirSync(trashDir())
  } catch {
    return []
  }
  return names
    .filter((n) => !n.startsWith('.'))
    .flatMap((n) => itemOf(n) ?? [])
    .sort((a, b) => b.deletedAt - a.deletedAt)
}

/**
 * Puts an item back where it was; if that name is taken since, beside it as "name 2" (nothing is
 * overwritten). Returns where it went.
 */
export function restoreTrashed(name: string) {
  const item = itemOf(name)
  if (!item) throw new Error('It’s no longer in .trash')
  const ext = item.kind === 'note' ? '.md' : item.kind === 'file' ? path.extname(item.from) : ''
  const base = item.kind === 'file' ? item.from.slice(0, item.from.length - ext.length) : item.from
  if (base.split('/').some((s) => !s || s.startsWith('.'))) throw new Error(`Can’t tell where “${name}” goes: move it out of .trash by hand`)
  const at = (to: string) => checkInVault(path.join(NOTES_DIR, ...to.split('/')) + ext)
  let to = base
  for (let n = 2; fs.existsSync(at(to)); n++) to = `${base} ${n}`
  const src = path.join(trashDir(), name)
  const dest = at(to)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const row = rowOf(name)
  fs.renameSync(src, dest)
  claimRestored(dest)
  // Its posts and stars follow it, also when it came back under another name.
  const moved = (ref: string) => (ref === item.from ? to : ref.startsWith(item.from + '/') ? to + ref.slice(item.from.length) : ref)
  if (row) {
    db.transaction(() => {
      for (const p of JSON.parse(row.posts) as TrashedPost[])
        stmt('UPDATE messages SET note_id = ?, hidden_at = ? WHERE id = ? AND note_id IS NULL').run(moved(p.note_id), p.hidden_at, p.id)
      restoreStars((JSON.parse(row.stars) as DroppedStar[]).map((s) => ({ ...s, ref: moved(s.ref) })))
      stmt('DELETE FROM trash WHERE name = ?').run(name)
    })()
  }
  markChanged()
  refresh()
  notify('notes')
  return { to, kind: item.kind }
}

function claimRestored(target: string) {
  if (!fs.statSync(target).isDirectory()) return claimMove(target)
  for (const e of fs.readdirSync(target)) claimRestored(path.join(target, e))
}

/** Deletes these for good: the ones on screen when it was confirmed. Returns how many went. */
export function emptyTrash(names: string[]) {
  // Never through a link: a .trash that points elsewhere isn't emptied.
  if (!fs.existsSync(trashDir())) return 0
  if (!fs.lstatSync(trashDir()).isDirectory()) throw new Error('.trash is a link: empty it by hand')
  let gone = 0
  for (const name of names) {
    if (!itemOf(name)) continue
    fs.rmSync(path.join(trashDir(), name), { recursive: true, force: true })
    stmt('DELETE FROM trash WHERE name = ?').run(name)
    gone++
  }
  return gone
}
