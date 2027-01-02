// Notes: a folder of markdown files (NOTES_DIR, default ~/notes) in Obsidian's format, so
// Obsidian can open it as a vault as it stands. The files are the source of truth; the index
// here (titles, links, backlinks) is in memory. A file watcher says when something changed; only
// then does refresh() walk the folder again (a stat per file, a read only for changed ones). Without
// a watcher, or after MAX_AGE_MS, it walks anyway. This file writes: making, saving, renaming and
// deleting. The index is in notes-index.server.ts, search, tags and backlinks in notes-find.server.ts, and
// a note's text on its own in notes-text.server.ts; all are imported from here. Server only.
import fs from 'node:fs'
import path from 'node:path'
import { mergeEdit } from '#/lib/tidy-todos'
import type { Clash } from '#/lib/merge3'
import { notify } from '#/server/bus.server'
import { hashOf } from '#/server/hash.server'
import { db, stmt, sqlLength } from '#/server/db.server'
import { claimMove, claimWrite } from '#/server/note-changes.server'
import { CHANNEL_MARK, checkFolder, checkNew, fileOf, folderPath, index, markChanged, noteChanged, NOTES_DIR, refresh, resolve } from '#/server/notes-index.server'
import type { Entry } from '#/server/notes-index.server'
import { fullTarget, isRelative } from '#/lib/note-links'
import { retargetLinks } from '#/server/notes-text.server'
import { forgetMove, recordMoves } from '#/server/note-move-log.server'
import { dropNoteReminder, renameFolderReminders, renameNoteReminder } from '#/server/note-reminders.server'
import { renameFolderOpened, renameOpened } from '#/server/opened-notes.server'
import { dropFolderStars, dropNoteStar, renameFolderStars, renameNoteStar } from '#/server/stars.server'
import { noteTrashed, trashName } from '#/server/trash.server'
import { places } from '#/server/places.server'
import { retargetPlaces } from '#/lib/place-links'
import { renameFolderWritten, renameWritten } from '#/server/written.server'
import type { TrashedPost } from '#/server/trash.server'

export { CHANNEL_MARK, NOTES_DIR, bodyOf, bySlug, channelAround, channelMarks, checkFolder, checkNew, checkTitle, fileOf, folders, isChannelFolder, isUnread, postFolder, markChanged, notesVersion, refresh, resolve, treeVersion, vaultFiles } from '#/server/notes-index.server'
export { allTags, backlinksOf, embedSource, linkLines, notesTagged, searchNotes } from '#/server/notes-find.server'
export type { EmbedSource, NoteFilter, NoteHit, TagCount } from '#/server/notes-find.server'
export { excerpt, insertUnderHeading, tagLines } from '#/server/notes-text.server'

export { hashOf }

// ── Writing ──────────────────────────────────────────────────────────────────────────────

/** Writes all or nothing: a temp file next to the note, then a rename. */
/**
 * Refuses a path in the vault that isn't really there: the note is a link (a write would go where it
 * points, a read would show what's there), or a folder on its way is a link out of the vault. Nothing
 * Nocha makes is a link, and the vault's walk skips them; this stops one made by a job's run from
 * turning the next save into a write elsewhere (Foo.md → ~/.bashrc).
 */
export function checkInVault(file: string) {
  const shown = path.relative(NOTES_DIR, file) || file
  const internal = (relative: string) => /(?:^|[\\/])\.nocha(?:$|[\\/]|-stage-)/i.test(relative)
  if (internal(shown)) throw new Error('Internal space files are private')
  let root: string
  try {
    root = fs.realpathSync(NOTES_DIR)
  } catch {
    return file // no vault yet: nothing in it can be a link
  }
  let st: fs.Stats | null = null
  try {
    st = fs.lstatSync(file)
  } catch {}
  if (st?.isSymbolicLink()) throw new Error(`“${shown}” is a link: Nocha doesn’t read or write through links`)
  // The nearest folder on its way that exists, as it really is.
  let dir = path.dirname(file)
  while (dir !== path.dirname(dir)) {
    try {
      fs.lstatSync(dir)
      break
    } catch {
      dir = path.dirname(dir)
    }
  }
  let real: string
  try {
    real = fs.realpathSync(dir)
  } catch {
    throw new Error(`“${shown}” is in a folder that’s a broken link`)
  }
  if (internal(path.relative(root, real))) throw new Error('Internal space files are private')
  if (real !== root && !real.startsWith(root + path.sep)) throw new Error(`“${shown}” is in a folder that links out of the notes folder`)
  return file
}

/** `read`: whoever writes it has read all of it (note-changes.server.ts). */
export function writeAtomic(file: string, body: string, read = false) {
  checkInVault(file)
  claimWrite(file, body, read)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  // A name takes 255 bytes at most: a long one is shortened in the temp file's.
  const name = path.basename(file)
  const tmp = path.join(path.dirname(file), `.${Buffer.byteLength(name) > 200 ? hashOf(name) : name}.${process.pid}.tmp`)
  fs.writeFileSync(tmp, body)
  // Who may read it stays as it was.
  const was = fs.statSync(file, { throwIfNoEntry: false })
  if (was) fs.chmodSync(tmp, was.mode & 0o777)
  fs.renameSync(tmp, file)
  noteChanged(file)
}

export class Conflict extends Error {
  /** For a save that couldn't be merged: why, and the lines both changed (server/note-conflicts.server.ts). */
  why?: 'clash' | 'no-base' | 'gone'
  clash?: Clash
}
const conflict = (message: string, why: Conflict['why'], clash?: Clash) => Object.assign(new Conflict(message), { why, clash })

/** Creates a note. Fails if one with that name is already in the folder. */
export function createNote(id: string, body: string) {
  checkNew(id)
  const file = fileOf(id)
  refresh()
  if (fs.existsSync(file) || resolve(id)?.id.toLowerCase() === id.toLowerCase())
    throw new Conflict(`There’s already a note called “${id}”`)
  writeAtomic(file, body)
  dropNoteReminder(id)
  forgetMove(id)
  refresh()
  notify('notes')
  return id
}

const CHANGED = 'This note changed elsewhere since you opened it'

/**
 * Saves an edit made from `baseHash` (the version it started from). If the file changed since and
 * `baseBody` (that version's text) is given, both sets of changes are merged (lib/merge3.ts); only
 * changes to the same lines throw a Conflict. Returns what the file now holds. `read`: as writeAtomic's.
 */
export function saveNote(id: string, body: string, baseHash: string, baseBody?: string, read = false): { hash: string; body: string } {
  const file = fileOf(id)
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  if (current === null) throw conflict('This note was deleted or renamed elsewhere', 'gone')
  // Already holds this text (the same edit saved from another tab or device): nothing to choose.
  if (current === body) return { hash: hashOf(body), body }
  if (hashOf(current) !== baseHash) {
    if (baseBody === undefined || hashOf(baseBody) !== baseHash) throw conflict(CHANGED, 'no-base')
    const r = mergeEdit(baseBody, body, current)
    if ('clash' in r) throw conflict(CHANGED, 'clash', r.clash)
    console.info(`notes: merged an edit of ${id} with a change made elsewhere`)
    body = r.text
    if (current === body) return { hash: hashOf(body), body }
  }
  writeAtomic(file, body, read)
  refresh()
  notify('notes')
  return { hash: hashOf(body), body }
}

/** Appends to a note (a blank line between), creating it if needed. */
export function appendNote(id: string, text: string, ifNew: () => string = () => '') {
  checkNew(id)
  const file = fileOf(id)
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ifNew()
  const sep = !current ? '' : current.endsWith('\n') ? '' : '\n'
  writeAtomic(file, current + sep + text.replace(/\n*$/, '\n'))
  refresh()
  notify('notes')
}

/** Whether two paths are one file: a rename by case alone, where the disk ignores case (a Mac's). */
/** A note's text, or null for one that isn't UTF-8: written again, its letters would be lost. */
function utf8(file: string) {
  const raw = fs.readFileSync(file)
  const text = raw.toString('utf8')
  return text.includes('\uFFFD') && !Buffer.from(text).equals(raw) ? null : text
}

/**
 * Says whether a folder is `a` or in it, in any case ([[work/Note]] finds Work/Note) unless there's another folder that differs only
 * in case, as there can be on Linux. Made before `a` moves.
 */
function insideOf(a: string) {
  const src = folderPath(a)
  const others = new Map<string, boolean>()
  return (folder: string) => {
    const start = folder.slice(0, a.length)
    if (start.toLowerCase() !== a.toLowerCase() || (folder.length > a.length && folder[a.length] !== '/')) return false
    if (start === a) return true
    if (!others.has(start)) others.set(start, !fs.existsSync(folderPath(start)) || sameFile(folderPath(start), src))
    return others.get(start)!
  }
}

function sameFile(a: string, b: string) {
  const [x, y] = [fs.statSync(a), fs.statSync(b)]
  return x.ino === y.ino && x.dev === y.dev
}

/**
 * The post a note is goes with it, by its id: found by its text, as after a move outside Nocha (syncFeeds), it'd be
 * lost when the rename changes the text (a link to itself). So does one waiting for its note to come back.
 */
const movePost = db.transaction((from: string, to: string) => {
  // Left by a note that was there, and is gone.
  stmt('UPDATE messages SET note_id = NULL, hidden_at = COALESCE(hidden_at, ?) WHERE note_id = ?').run(Date.now(), to)
  stmt('UPDATE messages SET note_id = ? WHERE note_id = ?').run(to, from)
  stmt('UPDATE OR REPLACE gone_posts SET note_id = ? WHERE note_id = ?').run(to, from)
})

const folderOf = (id: string) => id.slice(0, Math.max(0, id.lastIndexOf('/')))

/**
 * What a relative link (../Trips/Tour) becomes when its note goes from the folder `was` to `now`, or what it points to
 * moves (`moved`: a path before, and after). Null to leave it.
 */
function relativeNow(target: string, was: string, now: string, moved: (p: string) => string, before: Map<string, Entry>) {
  const full = fullTarget(target, was)
  if (!full) return null
  const there = resolve(full, before)?.id ?? full
  const to = moved(there)
  if (was === now && to === there) return null
  // A note, or a file as it's written; not one that isn't there.
  if (!index.has(to) && !fs.existsSync(path.join(NOTES_DIR, to))) return null
  const next = path.posix.relative(now, to)
  return next.startsWith('../') ? next : `./${next}`
}

/**
 * Renames or moves a note, and updates [[links]] to it in other notes so they keep working
 * (as Obsidian does). Returns how many notes had links updated.
 */
export function renameNote(id: string, newId: string) {
  const from = fileOf(id)
  const to = fileOf(newId)
  // Moved with the name it has, whatever that is; a new name is one Obsidian allows.
  const nameOf = (x: string) => x.slice(x.lastIndexOf('/') + 1)
  if (nameOf(id) !== nameOf(newId)) checkNew(newId)
  refresh()
  const self = index.get(id)
  if (!self) throw new Conflict('This note was deleted or renamed elsewhere')
  if (id === newId) return 0
  // Another note there, in any case: 'plan' renamed to 'Plan' would replace Plan.md, for good.
  const clash = [...index.keys()].some((k) => k !== id && k.toLowerCase() === newId.toLowerCase())
  if (clash || (fs.existsSync(to) && !sameFile(from, to)))
    throw new Conflict(`There’s already a note called “${newId}”`)

  // Which notes link here, found before the move (links resolve against the old name).
  const before = new Map(index)
  const linking = [...before.values()].filter((e) => e.targets.some((t: string) => resolve(t, before)?.id === id))
  const project = stmt('SELECT folder, overview FROM projects WHERE overview = ? OR memory = ?').get(id, id) as { folder: string; overview: string } | undefined
  if (project && !newId.startsWith(project.folder + '/')) throw new Error('Keep the overview and memory in their project folder.')
  checkInVault(from)
  checkInVault(to)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  claimMove(from)
  claimMove(to)
  fs.renameSync(from, to)
  if (project) {
    if (project.overview === id) stmt('UPDATE projects SET overview = ? WHERE overview = ?').run(newId, id)
    else stmt('UPDATE projects SET memory = ? WHERE memory = ?').run(newId, id)
  }
  renameNoteStar(id, newId)
  renameOpened(id, newId)
  renameWritten(id, newId)
  renameNoteReminder(id, newId)
  recordMoves([{ from: id, to: newId }])
  movePost(id, newId)
  markChanged()
  refresh()

  // Write the shortest form that still finds the note: its name, or its path if the name is shared.
  const newTitle = newId.slice(newId.lastIndexOf('/') + 1)
  const linkText = resolve(newTitle)?.id === newId ? newTitle : newId
  // Resolve against the index as it was, so a link to another note with the same name
  // ([[Plan]] for 'Plan' when 'Work/Plan' moves) is left alone.
  const wasHere = (target: string) => resolve(target, before)?.id === id
  const moved = (was: string) => (was === id ? newId : was)
  let changed = 0
  // Its own relative links start from where it is now.
  for (const e of new Set([...linking, self])) {
    const eid = e.id === id ? newId : e.id
    const file = fileOf(eid)
    const body = utf8(file)
    if (body === null) continue
    const next = retargetLinks(body, (target) =>
      isRelative(target) ? relativeNow(target, e.folder, folderOf(eid), moved, before) : wasHere(target) ? linkText : null,
    )
    if (next !== body) {
      writeAtomic(file, next)
      changed++
    }
  }
  refresh()
  notify('notes')
  return changed
}

/** Deletes a note by moving it to .trash/ in the folder, which Obsidian also uses. */
/** Into .trash. Returns its name there, to restore it by (nothing, if there was no such note). */
export function trashNote(id: string) {
  const file = fileOf(id)
  if (!fs.existsSync(file)) return
  const { name, file: dest } = trashName(id, '.md')
  const posts = stmt('SELECT id, note_id, hidden_at FROM messages WHERE note_id = ?').all(id) as TrashedPost[]
  claimMove(file)
  fs.renameSync(file, dest)
  const stars = dropNoteStar(id)
  forgetMove(id)
  markChanged()
  refresh()
  notify('notes')
  noteTrashed(name, id, posts, stars)
  return name
}

/** Check once before updating project agents and again when the folder moves. */
export function checkFolderMove(from: string, to: string) {
  const a = checkFolder(from)
  const b = checkFolder(to)
  if (!a || !b) throw new Error('A folder needs a name')
  if (a === b) return 0
  if (b.toLowerCase().startsWith(a.toLowerCase() + '/')) throw new Error('A folder can’t go inside itself')
  const src = folderPath(a)
  const dest = folderPath(b)
  if (!fs.existsSync(src)) throw new Conflict('This folder was moved or deleted elsewhere')
  if (fs.existsSync(dest) && !sameFile(src, dest)) throw new Conflict(`There’s already a folder called “${b}”`)
  checkInVault(src)
  checkInVault(dest)
  return { a, b, src, dest }
}

/**
 * Renames or moves a folder with everything in it. Links ([[Note]] or [text](Note.md)) written with a
 * path that no longer finds the note are updated: the folder's full path ([[Old/Note]]), or the end of a path through it
 * ([[Old/Note]] for Parent/Old/Note when Parent/Old moves). Links by name alone keep working anyway. So are /links to
 * the folder, or one in it (lib/place-links.ts).
 * Returns how many notes changed.
 */
export function renameFolder(from: string, to: string, prepared: string[] = []) {
  const move = checkFolderMove(from, to)
  if (!move) return 0
  const { a, b, src, dest } = move
  const projects = stmt('SELECT id, folder, overview, memory, channel FROM projects').all() as { id: number; folder: string; overview: string; memory: string | null; channel: string }[]
  const nextPath = (p: string) => p === a || p.startsWith(a + '/') ? b + p.slice(a.length) : p
  for (const p of projects) {
    if (nextPath(p.folder) !== p.folder && !prepared.includes(p.channel)) throw new Error('Move this project from its folder menu.')
    if ([p.overview, p.memory].some((id) => id && !nextPath(id).startsWith(nextPath(p.folder) + '/')))
      throw new Error('Keep the overview and memory in their project folder.')
  }
  // Where links pointed before the move.
  refresh()
  const { find } = places()
  const before = new Map(index)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  // Each note in it, where it was and where it goes: the move is mine.
  const moves: { from: string; to: string }[] = []
  const inside = insideOf(a)
  for (const e of before.values())
    if (inside(e.folder)) {
      claimMove(fileOf(e.id))
      claimMove(fileOf(b + e.id.slice(a.length)))
      moves.push({ from: e.id, to: b + e.id.slice(a.length) })
    }
  db.transaction(() => {
    for (const p of projects) {
      const memory = p.memory && nextPath(p.memory)
      if (nextPath(p.overview) !== p.overview || memory !== p.memory)
        stmt('UPDATE projects SET folder = ?, overview = ?, memory = ? WHERE id = ?').run(nextPath(p.folder), nextPath(p.overview), memory, p.id)
    }
    fs.renameSync(src, dest)
  })()
  renameFolderStars(a, b)
  renameFolderOpened(a, b)
  renameFolderWritten(a, b)
  renameFolderReminders(a, b)
  recordMoves(moves)
  markChanged()
  refresh()
  const prefix = a.toLowerCase() + '/'
  const moved = (p: string) => (`${p}/`.toLowerCase().startsWith(prefix) ? b + p.slice(a.length) : p)
  const went = new Set(moves.map((m) => m.from))
  const folderWas = new Map(moves.map((m) => [m.to, folderOf(m.from)]))
  /** What a link's target becomes, or null to leave it; in a note in the folder `here`, and in `was` before. */
  const retarget = (note: string, was: string, here: string) => {
    const t = note.trim()
    if (isRelative(t)) return relativeNow(t, was, here, moved, before)
    if (!t.includes('/')) return null // by name: still finds it
    const lower = t.toLowerCase()
    const hit = resolve(t, before)
    if (hit && !went.has(hit.id)) return null
    // Written with the folder's full path (also to a note not written yet).
    if (lower.startsWith(prefix)) return `${b}/${t.slice(prefix.length)}`
    // The end of a path through the folder: only if it no longer finds the note.
    if (!hit) return null
    const now = b + hit.id.slice(a.length)
    const n = now.toLowerCase()
    return n === lower || n.endsWith('/' + lower) ? null : now
  }
  let changed = 0
  for (const e of index.values()) {
    const file = fileOf(e.id)
    const body = utf8(file)
    if (body === null) continue
    const next = retargetPlaces(retargetLinks(body, (t) => retarget(t, folderWas.get(e.id) ?? e.folder, e.folder)), find, a, b)
    if (next !== body) {
      writeAtomic(file, next)
      changed++
    }
  }
  refresh()
  notify('notes')
  return changed
}

/** Deletes a folder by moving it, with everything in it, to .trash/. */
export function trashFolder(folder: string) {
  const f = checkFolder(folder)
  if (!f) throw new Error('Not a folder')
  const src = folderPath(f)
  if (!fs.existsSync(src)) return
  const { name, file: dest } = trashName(f, '')
  const files: string[] = []
  const inside = insideOf(f)
  for (const e of refresh().values())
    if (inside(e.folder)) files.push(fileOf(e.id))
  const posts = stmt('SELECT id, note_id, hidden_at FROM messages WHERE substr(note_id, 1, ?) = ?').all(sqlLength(f) + 1, f + '/') as TrashedPost[]
  files.forEach(claimMove)
  fs.renameSync(src, dest)
  const stars = dropFolderStars(f)
  markChanged()
  refresh()
  notify('notes')
  noteTrashed(name, f, posts, stars)
  return name
}

/** A note's text straight from its file, or null if it isn't there. */
export function readNoteFile(id: string) {
  const file = checkInVault(fileOf(id))
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
}

/** Tags a folder as a channel's (writes its `.channel`). */
export function writeChannelMark(folder: string, channelId: string) {
  const f = checkFolder(folder)
  if (!f) throw new Error('The top of the notes folder can’t be a channel')
  writeAtomic(
    path.join(folderPath(f), CHANNEL_MARK),
    `# This folder is a channel: Nocha shows its notes as posts in a channel.\nchannel: ${channelId}\n`,
  )
  refresh({ force: true })
}

/** Takes a folder's channel tag away (its notes stay). */
export function removeChannelMark(folder: string) {
  fs.rmSync(path.join(folderPath(checkFolder(folder)), CHANNEL_MARK), { force: true })
  markChanged()
  refresh({ force: true })
}

/** Makes a folder (and its parents). */
export function createFolder(folder: string) {
  const f = checkFolder(folder)
  if (!f) throw new Error('A folder needs a name')
  fs.mkdirSync(path.join(NOTES_DIR, ...f.split('/')), { recursive: true })
  markChanged()
  refresh()
  notify('notes')
  return f
}

/** "Untitled", or "Untitled 2", ... : the first free name in a folder. */
export function freeName(folder: string, base = 'Untitled') {
  refresh()
  for (let n = 1; ; n++) {
    const title = n === 1 ? base : `${base} ${n}`
    const id = folder ? `${folder}/${title}` : title
    if (!index.has(id) && !fs.existsSync(fileOf(id))) return id
  }
}

export type { Entry as NoteEntry }
