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
// history goes with it.
import path from 'node:path'
import { db, stmt } from './db.server'
import { laterLines } from './later-lines.server'
import { storeOnce, stored } from './settings.server'
import { hashOf } from './hash.server'
import { renameOpened } from './opened-notes.server'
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

type Claim = { hash: string | null; author: string; via: Via; at: number }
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
export function claimWrite(file: string, body: string | null) {
  const { author, via } = current()
  claims().set(file, { hash: body === null ? null : hashOf(body), author, via, at: Date.now() })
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
export function ownsFile(author: string, file: string) {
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

/**
 * Records the notes that changed since the last walk: `seen` are those whose text differs from
 * note_state (new or changed), `gone` those no longer there. The first walk ever only notes where
 * things stand.
 */
export function recordChanges(seen: Seen[], gone: { id: string; file: string }[]) {
  const known = state()
  const first = seeding()
  if (first) storeOnce('note_state_seeded', String(Date.now()))
  if (seen.length === 0 && gone.length === 0) return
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
    const goneByHash = new Map<string, { id: string; file: string }>()
    for (const x of gone) {
      const h = known.get(x.id)
      if (h) goneByHash.set(h, x)
    }
    const moved = new Set<string>()
    for (const s of seen) {
      if (s.body === null) continue
      const hash = hashOf(s.body)
      const was = known.has(s.id) ? undefined : goneByHash.get(hash)
      if (was) {
        goneByHash.delete(hash)
        moved.add(was.id)
        move.run(s.id, was.id)
        moveSeen.run(s.id, was.id)
        renameOpened(was.id, s.id)
        renameWritten(was.id, s.id)
        drop.run(was.id)
        known.delete(was.id)
        const who = claimFor(s.file, hash) ?? claimFor(was.file, null) ?? sessionFor(s.file, s.mtime)
        add.run(s.id, who?.author ?? 'outside', who?.via ?? 'nocha', now, `moved from ${was.id}`, JSON.stringify(laterLines(s.body)))
      } else {
        const who = claimFor(s.file, hash) ?? sessionFor(s.file, s.mtime)
        const before = known.has(s.id) ? (s.before ?? undefined) : null
        add.run(s.id, who?.author ?? 'outside', who?.via ?? 'nocha', now, summarize(before, s.body), JSON.stringify(laterLines(s.body)))
        if (who?.author === 'me') seenMine.run(s.id, hash, s.body, now)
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
  })()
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

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`

/**
 * One line on what changed: "new note", "added 3 lines under ## Log", "removed 1 line",
 * "added 2 lines, removed 1 under ## To do". `before` undefined: the old text isn't known (Nocha
 * was down): "changed".
 */
export function summarize(before: string | null | undefined, after: string): string {
  if (before === null) return 'new note'
  if (before === undefined) return 'changed'
  const was = new Map<string, number>()
  for (const l of before.split('\n')) if (l.trim()) was.set(l, (was.get(l) ?? 0) + 1)
  const lines = after.split('\n')
  let added = 0
  let firstAdded = -1
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!l.trim()) continue
    const n = was.get(l) ?? 0
    if (n > 0) was.set(l, n - 1)
    else {
      added++
      if (firstAdded < 0) firstAdded = i
    }
  }
  const removed = [...was.values()].reduce((a, b) => a + b, 0)
  if (!added && !removed) return 'changed spacing'
  let under = ''
  for (let i = firstAdded; i >= 0; i--)
    if (/^#{1,6} /.test(lines[i]) && i !== firstAdded) {
      under = ` under ${lines[i].trim()}`
      break
    }
  if (added && removed) return `added ${plural(added, 'line')}, removed ${removed}${under}`
  if (added) return `added ${plural(added, 'line')}${under}`
  return `removed ${plural(removed, 'line')}`
}

export function isVia(v: unknown): v is Via {
  return typeof v === 'string' && (VIA as readonly string[]).includes(v)
}
