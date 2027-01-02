// Who changed each note, and how. Server only.
//
// Every change to a note is seen by the index walk (notes.server.ts refresh), which compares each note
// with the version last recorded here (note_state: survives restarts, so a change made while Nocha
// was down is still found). Each change is put down to a writer, in this order:
// 1. A claim: Nocha itself wrote that file in the last minute (writeAtomic, a rename, a delete), as
//    `me` (the editor, a to-do, voice) or as whoever it wrote for (a job's post: the job).
// 2. A writer session: something outside Nocha said it would write there (POST /api/writers: a job's
//    run or its `after`, a reply in a thread, Claude in Nocha), with the folders it may write. A
//    change in those folders while it was open is its.
//    Two open at once with places that overlap (every study job may write all of Study/): the one
//    whose channel the file belongs to (its folder, or the note beside it, Study/Rust.md) has it.
// 3. Otherwise `outside`: Obsidian, git, a script.
// A note that disappears and one that appears with the same text in the same walk is a move: its
// history goes with it, and so does all that's kept by its name when Nocha didn't move it itself (followMove).
import fs from 'node:fs'
import path from 'node:path'
import { db, stmt } from './db.server'
import { countWords, countsOf, diffLines, isHeading, mentionedIn } from '#/lib/note-diff'
import { laterLines } from './later-lines.server'
import { splitFrontmatter } from '#/lib/tags'
import { storeOnce, stored } from './settings.server'
import { hashOf } from './hash.server'
import { recordMoves } from './note-move-log.server'
import { renameNoteReminder } from './note-reminders.server'
import { renameOpened } from './opened-notes.server'
import { renameFolderStars, renameNoteStar } from './stars.server'
import { renameWritten } from './written.server'
import { notesDir } from './paths.server'

/** Who changed it: `me`, `nocha` (its own upkeep: aliases, links), a job's name, a DM (dm-<agent>), or `outside`. */
export type NoteChange = { id: number; noteId: string; author: string; via: string; at: number; summary: string }

const VIA = ['nocha', 'run', 'after', 'reply', 'agent'] as const
/** `tidy`: to-dos moved to the note's end (tidy-todos.server.ts), which is never news. */
type Via = (typeof VIA)[number] | 'tidy'

const CLAIM_MS = 60_000
/** A session without an end (its writer crashed) counts as ended this long after it started. */
const SESSION_MAX_MS = 2 * 60 * 60_000
/** A file's time is the change's: a little margin either side of a session for clocks and buffering. */
const MARGIN_MS = 5_000
const KEEP_DAYS = 365

// read: written by someone with the whole note before them (the editor's save), so they've seen all of it.
type Claim = { hash: string | null; author: string; via: Via; at: number; read?: boolean }
type G = { __noteClaims?: Map<string, Claim>; __noteAuthor?: { author: string; via: Via }[]; __noteState?: Map<string, string> }
const g = globalThis as G
const claims = () => (g.__noteClaims ??= new Map())
const authorStack = () => (g.__noteAuthor ??= [])

/** Runs `fn` with Nocha's writes put down to `author` (a job's post: the job; upkeep: `nocha`). Default `me`. */
export function asAuthor<T>(author: string, via: Via, fn: () => T): T {
  authorStack().push({ author, via })
  try {
    return fn()
  } finally {
    authorStack().pop()
  }
}

const current = () => authorStack().at(-1) ?? { author: 'me', via: 'nocha' as Via }

/** Nocha is about to write `file` with `body` (null: removing it). */
export function claimWrite(file: string, body: string | null, read = false) {
  const { author, via } = current()
  claims().set(file, { hash: body === null ? null : hashOf(body), author, via, at: Date.now(), read })
}

/** Nocha moved or removed `file` without changing its text (a rename, the trash): any version counts. */
export function claimMove(file: string) {
  const { author, via } = current()
  claims().set(file, { hash: '*', author, via, at: Date.now() })
}

function claimFor(file: string, hash: string | null): Claim | undefined {
  const c = claims().get(file)
  if (!c || Date.now() - c.at > CLAIM_MS) return undefined
  return c.hash === '*' || c.hash === hash ? c : undefined
}

// ── Writer sessions (POST /api/writers) ────────────────────────────────────────────────────────

export function openSession(author: string, via: Via, places: string[]) {
  return Number(
    stmt(`INSERT INTO writer_sessions (author, via, places, started_at) VALUES (?, ?, ?, ?)`).run(
      author,
      via,
      JSON.stringify(places),
      Date.now(),
    ).lastInsertRowid,
  )
}

export function closeSession(id: number) {
  return stmt(`UPDATE writer_sessions SET ended_at = ? WHERE id = ? AND ended_at IS NULL`).run(Date.now(), id).changes > 0
}

type SessionRow = { author: string; via: Via; places: string; started_at: number; ended_at: number | null }

function sessionFor(file: string, at: number): SessionRow | undefined {
  const rows = stmt(
    `SELECT author, via, places, started_at, ended_at FROM writer_sessions
     WHERE started_at <= ? AND COALESCE(ended_at, started_at + ?) >= ? ORDER BY started_at DESC`,
  ).all(at + MARGIN_MS, SESSION_MAX_MS, at - MARGIN_MS) as SessionRow[]
  const open = rows.filter((r) => (JSON.parse(r.places) as string[]).some((p) => file === p || file.startsWith(p.replace(/\/+$/, '') + '/')))
  if (open.length < 2) return open[0]
  return open.find((r) => ownsFile(r.author, file)) ?? open[0]
}

/** Whether `file` is in the channel folder of `author` (a job's channel has its name), or is the note beside it. */
function ownsFile(author: string, file: string) {
  const rel = path.relative(notesDir(), file).split(path.sep).join('/')
  return rel.endsWith('.md') && ownsNote(author, rel.slice(0, -3))
}

/** Whether note `id` is in the channel folder of `author`, or is the note beside it (Study/Rust for Study/Rust/). */
export function ownsNote(author: string, id: string) {
  const folder = stmt('SELECT folder FROM channels WHERE id = ?', true).get(author) as string | null | undefined
  return !!folder && (id === folder || id.startsWith(`${folder}/`))
}

// ── Recording ──────────────────────────────────────────────────────────────────────────────────

/** What the walk found for one note: its text now (null: gone), and when it changed (the file's time). */
// body: null the first time ever (seeding()): only the hash is recorded then, no text needed.
export type Seen = { id: string; file: string; body: string | null; hash?: string; mtime: number; before?: string }

/** Nothing recorded yet: the first walk records every note's hash, as no change. */
export function seeding() {
  return stored('note_state_seeded') === undefined
}

function state() {
  if (!g.__noteState) {
    g.__noteState = new Map((stmt(`SELECT note_id, hash FROM note_state`).all() as { note_id: string; hash: string }[]).map((r) => [r.note_id, r.hash]))
  }
  return g.__noteState
}

/** The hash last recorded for each note: what the walk compares against. */
export function knownHash(id: string) {
  return state().get(id)
}

/** Every note recorded (to find the ones gone). */
export function knownIds() {
  return state().keys()
}

const lost = (p: string) => {
  try {
    fs.lstatSync(p)
    return false
  } catch (e) {
    // Not one that only can't be read now.
    return ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')
  }
}

type Move = { from: string; to: string }

/** Notes moved outside Nocha (Obsidian, a script): what's kept by their names follows them, as when Nocha moves one (notes.server.ts renameNote). */
function followMoves(moves: Move[], known: Iterable<string>) {
  if (!moves.length) return
  for (const { from, to } of moves) {
    renameNoteStar(from, to)
    renameNoteReminder(from, to)
    // A project's overview or memory, while it stays in the project's folder (what its agent may read).
    for (const key of ['overview', 'memory'] as const)
      stmt(`UPDATE projects SET ${key} = ? WHERE ${key} = ? AND substr(?, 1, length(folder) + 1) = folder || '/'`).run(to, from, to)
  }
  // What's still being written under the old name goes into the note, and its old address leads to it.
  recordMoves(moves)
  // A whole folder: gone from where it was, and with nothing but these where it is.
  const arrived = new Set(moves.map((m) => m.to))
  const folders = new Map<string, string>()
  for (const { from, to } of moves) {
    const [a, b] = [from.split('/'), to.split('/')]
    if (a.at(-1) !== b.at(-1)) continue
    while (a.length && b.length && a.at(-1) === b.at(-1)) {
      a.pop()
      b.pop()
    }
    if (a.length && b.length) folders.set(a.join('/'), b.join('/'))
  }
  for (const [a, b] of folders) {
    if (!lost(path.join(notesDir(), ...a.split('/')))) continue
    if ([...known].some((id) => id.startsWith(b + '/') && !arrived.has(id))) continue
    renameFolderStars(a, b)
  }
}

/**
 * Records the notes that changed since the last walk: `seen` are those whose text differs from
 * note_state (new or changed), `gone` those no longer there. The first walk ever only notes where
 * things stand. Returns the notes found to have moved.
 */
export function recordChanges(seen: Seen[], gone: { id: string; file: string }[]): Move[] {
  const known = state()
  const first = seeding()
  if (first) storeOnce('note_state_seeded', String(Date.now()))
  const moves: Move[] = []
  if (seen.length === 0 && gone.length === 0) return moves
  const now = Date.now()
  const put = stmt(`INSERT INTO note_state (note_id, hash) VALUES (?, ?) ON CONFLICT (note_id) DO UPDATE SET hash = excluded.hash`)
  const drop = stmt(`DELETE FROM note_state WHERE note_id = ?`)
  const add = stmt(`INSERT INTO note_changes (note_id, author, via, at, summary, later) VALUES (?, ?, ?, ?, ?, ?)`)
  const move = stmt(`UPDATE note_changes SET note_id = ? WHERE note_id = ?`)
  // What I've seen (notes-new.server.ts): a move takes it along; my own writes I've seen.
  const moveSeen = stmt(`UPDATE OR REPLACE note_seen SET note_id = ? WHERE note_id = ?`)
  const seenMine = stmt(
    `INSERT INTO note_seen (note_id, hash, body, seen_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (note_id) DO UPDATE SET hash = excluded.hash, body = excluded.body, seen_at = excluded.seen_at`,
  )
  // The text before, when this process hasn't read it (just started): the version I last saw, if that's the one.
  const lastSeen = (id: string, hash: string) => (stmt(`SELECT body FROM note_seen WHERE note_id = ? AND hash = ?`).get(id, hash) as { body: string } | undefined)?.body
  db.transaction(() => {
    if (first) {
      for (const s of seen) {
        const h = s.hash ?? (s.body !== null ? hashOf(s.body) : null)
        if (h === null) continue
        put.run(s.id, h)
        known.set(s.id, h)
      }
      return
    }
    // Moves: a note gone and one new with the same text.
    const goneByHash = new Map<string, { id: string; file: string }[]>()
    const missing = new Set(gone.map((x) => x.id))
    const isNew = seen.some((s) => s.body !== null && !known.has(s.id))
    const newHashes = new Set(isNew ? seen.flatMap((s) => (s.body !== null && !known.has(s.id) ? [hashOf(s.body)] : [])) : [])
    if (isNew)
      for (const [id, h] of known) {
        if (!newHashes.has(h)) continue
        const file = path.join(notesDir(), ...id.split('/')) + '.md'
        // Gone, though this wasn't a walk that would have said so (one note read again: notes-index.server.ts refreshSome).
        if (missing.has(id) || (gone.length === 0 && lost(file))) goneByHash.set(h, [...(goneByHash.get(h) ?? []), { id, file }])
      }
    /** The one that's now `id`: by its name if several went with that text (empty notes, say), else none of them. */
    const goneAs = (id: string, hash: string) => {
      const all = goneByHash.get(hash) ?? []
      const name = id.slice(id.lastIndexOf('/') + 1)
      const it = all.find((x) => x.id.slice(x.id.lastIndexOf('/') + 1) === name) ?? (all.length === 1 ? all[0] : undefined)
      if (it) goneByHash.set(hash, all.filter((x) => x !== it))
      return it
    }
    const outside: Move[] = []
    const moved = new Set<string>()
    for (const s of seen) {
      if (s.body === null) continue
      const hash = hashOf(s.body)
      const was = known.has(s.id) ? undefined : goneAs(s.id, hash)
      if (was) {
        moved.add(was.id)
        moves.push({ from: was.id, to: s.id })
        // Nocha's own move did this itself, and put back from the trash it has its own.
        const own = claims().get(s.file)
        if (!(own?.hash === '*' && Date.now() - own.at <= CLAIM_MS)) outside.push({ from: was.id, to: s.id })
        move.run(s.id, was.id)
        moveSeen.run(s.id, was.id)
        renameOpened(was.id, s.id)
        renameWritten(was.id, s.id)
        drop.run(was.id)
        known.delete(was.id)
        const who = claimFor(s.file, hash) ?? claimFor(was.file, null) ?? sessionFor(s.file, s.mtime)
        add.run(s.id, who?.author ?? 'outside', who?.via ?? 'nocha', now, `moved from ${was.id}`, JSON.stringify(laterLines(s.body)))
      } else {
        const claim = claimFor(s.file, hash)
        const who = claim ?? sessionFor(s.file, s.mtime)
        const before = known.has(s.id) ? (s.before ?? lastSeen(s.id, known.get(s.id)!)) : null
        add.run(s.id, who?.author ?? 'outside', who?.via ?? 'nocha', now, summarize(before, s.body), JSON.stringify(laterLines(s.body)))
        // Mine, so seen; but a to-do ticked or a link renamed in a note isn't reading what someone else wrote in it: then
        // only if I had seen the version before.
        if (who?.author === 'me' && (claim?.read || !known.has(s.id) || lastSeen(s.id, known.get(s.id)!) !== undefined)) seenMine.run(s.id, hash, s.body, now)
      }
      put.run(s.id, hash)
      known.set(s.id, hash)
    }
    for (const x of gone) {
      if (moved.has(x.id) || !known.has(x.id)) continue
      const who = claimFor(x.file, null) ?? sessionFor(x.file, now)
      add.run(x.id, who?.author ?? 'outside', who?.via ?? 'nocha', now, 'deleted', null)
      drop.run(x.id)
      known.delete(x.id)
    }
    followMoves(outside, known.keys())
  })()
  return moves
}

/** The last changes to a note, newest first. */
export function changesOf(noteId: string, limit = 20): NoteChange[] {
  return stmt(
    `SELECT id, note_id AS noteId, author, via, at, summary FROM note_changes WHERE note_id = ? ORDER BY at DESC, id DESC LIMIT ?`,
  ).all(noteId, limit) as NoteChange[]
}

/** Drops what's older than a year (daily, from plugins/background.ts). */
export function pruneChanges() {
  const cut = Date.now() - KEEP_DAYS * 86_400_000
  stmt(`DELETE FROM note_changes WHERE at < ?`).run(cut)
  stmt(`DELETE FROM writer_sessions WHERE started_at < ?`).run(cut)
}

// ── Summaries ──────────────────────────────────────────────────────────────────────────────────

/**
 * One line on what changed: "new note", "added 3 lines under ## Log", "removed 1 line",
 * "reworded 1 line, added 2 under ## To do", "mentioned in Daily/2026-12-28" (a line under
 * ## Mentions is all there is), "changed properties" (only its frontmatter). `before` undefined: the old text isn't known: "changed".
 * lib/note-diff.ts readSummary reads them back.
 */
export function summarize(before: string | null | undefined, after: string): string {
  if (before === null) return 'new note'
  if (before === undefined) return 'changed'
  const was = splitFrontmatter(before)
  const now = splitFrontmatter(after)
  const lines = diffLines(was.content, now.content)
  if (!lines.length) return was.frontmatter === now.frontmatter ? 'changed spacing' : 'changed properties'
  const mention = mentionedIn(lines)
  if (mention) return `mentioned in ${mention}`
  const words = countWords(countsOf(lines))
  // The heading over the first line that's new, as it's written.
  const fresh = new Set(lines.flatMap((l) => (l.now === undefined ? [] : [l.now])))
  const all = now.content.split('\n')
  const first = all.findIndex((l) => fresh.has(l))
  const under = first < 0 ? undefined : all.slice(0, first).filter(isHeading).at(-1)
  return words + (under ? ` under ${under.trim()}` : '')
}

export function isVia(v: unknown): v is Via {
  return typeof v === 'string' && (VIA as readonly string[]).includes(v)
}
