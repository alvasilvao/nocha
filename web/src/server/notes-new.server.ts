// New in my notes: notes someone else changed since I last saw them, a card per run (who changed
// them and when) for the New in notes page (routes/notes-news.tsx); its list of runs, seen ones too
// (routes/notes-news_.all.tsx); and on a note's page, what's new
// since my last visit. Server only.
//
// note_seen keeps the version of each note I last saw: when I open it (the note page tells), write it
// in Nocha (note-changes.server.ts records it), or mark its card on New in notes seen (in the version the card showed). A note is new when its
// text differs from that version and someone other than me changed it since (note_changes): a job, a
// reply, Claude, or an edit outside Nocha. Left out, so nothing comes up twice or as noise:
// - posts (a channel's notes, thread notes): their channel already shows them;
// - what a channel's job did to its own channel's notes around a post of its (a study lesson's
//   topic note, Study/Rust.md: Covered, Next, Notes on me): the post has it;
// - Archive/: copies kept (the daily review's originals), not news.
// A note left out only for those is marked seen on the way, so it isn't looked at again.
import { db, stmt } from './db.server'
import { storeOnce, stored } from './settings.server'
import { DEFAULT_AGENT, agentOfDm } from '#/lib/dm'
import { jobsByName } from './jobs.server'
import { changesOf, ownsNote, type NoteChange } from './note-changes.server'
import { bodyOf, refresh } from './notes.server'
import { postNoteOfThreadNote } from './thread-notes.server'
import { splitFrontmatter } from '#/lib/tags'
import { noteName } from '#/lib/post-title'
import { dayNamed } from '#/lib/daily-name'
import { hm, ymd } from '#/lib/dates'
import { QUIET, countWords, countsOf, didOf, diffLines, isHeading, mentionWords, mentionedIn, newWords, readSummary, runSays, wordDiff } from '#/lib/note-diff'
import type { Bit, Did, DiffLine } from '#/lib/note-diff'

export type ChangeLine = { id: number; who: string; how: string; at: number; summary: string }
export type NewNote = {
  id: string
  /** The version shown: marking it seen counts only if it's still the one there. */
  hash: string
  title: string
  folder: string
  /** Who changed it since I last saw it, newest first. */
  changes: ChangeLine[]
  /** Lines in it now that weren't in the version I saw (the first few), and how many more. */
  added: string[]
  more: number
  /** Lines gone since. */
  removed: number
  at: number
}
/** A note on a run's card. */
export type CardNote = NewNote & {
  /** What was done to it, and in words: "New person, mentioned in Mon 28 Dec". */
  did: Did
  words: string
  /** The first lines that differ, by heading, and how many more. */
  diff: { under: string; lines: ShownLine[] }[]
  moreDiff: number
}
/** A line that's new (`now`), gone (`was`), or reworded (both, the changed words marked). */
export type ShownLine = { was?: Bit[]; now?: Bit[] }

const SHOWN_LINES = 6

type Seen = { hash: string; body: string; seen_at: number }

/** The first time: every note as it is now counts as seen (nothing old shows up as new). */
function seedOnce() {
  if (stored('note_seen_seeded') !== undefined) return
  const now = Date.now()
  const put = stmt(`INSERT OR IGNORE INTO note_seen (note_id, hash, body, seen_at) VALUES (?, ?, ?, ?)`)
  db.transaction(() => {
    for (const e of refresh().values()) put.run(e.id, e.hash, bodyOf(e), now)
    storeOnce('note_seen_seeded', String(now))
  })()
}

/**
 * A note I've seen: by id (as it is now), or with the hash of the version I saw (a card, the note
 * page): if it has changed since, that's news I haven't seen, so it stays unseen.
 */
export type SeenNote = string | { id: string; hash?: string }

/** I've seen these notes. */
export function markSeen(list: SeenNote[]) {
  seedOnce()
  const notes = refresh()
  const now = Date.now()
  const put = stmt(
    `INSERT INTO note_seen (note_id, hash, body, seen_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (note_id) DO UPDATE SET hash = excluded.hash, body = excluded.body, seen_at = excluded.seen_at`,
  )
  db.transaction(() => {
    for (const n of list) {
      const { id, hash } = typeof n === 'string' ? { id: n, hash: undefined } : n
      const e = notes.get(id)
      if (e && (hash === undefined || hash === e.hash)) put.run(e.id, e.hash, bodyOf(e), now)
    }
  })()
}

/** Lines in `now` that aren't in `was` (as many times as they appear), and how many of `was` are gone. */
export function lineDiff(was: string, now: string) {
  const left = new Map<string, number>()
  for (const l of was.split('\n')) if (l.trim()) left.set(l, (left.get(l) ?? 0) + 1)
  const added: string[] = []
  for (const l of now.split('\n')) {
    if (!l.trim()) continue
    const n = left.get(l) ?? 0
    if (n > 0) left.set(l, n - 1)
    else added.push(l)
  }
  return { added, removed: [...left.values()].reduce((a, b) => a + b, 0) }
}

/** A line as it reads: [[Daily/2026-12-18]] as 2026-12-18, [[Places/Ellery|Ellery]] as Ellery. */
export const plainLine = (l: string) =>
  l.replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, label?: string) => label ?? target.split('/').pop()!.split('#')[0])

const HOW: Record<string, string> = { run: 'a run', after: 'after its run', reply: 'a reply in a thread', agent: 'a conversation' }

/** Who changed it, in words: "You", "🗒 Daily review", "🟧 Nocha" (the DM), "Outside Nocha"; and how. */
export async function changeLines(rows: NoteChange[]): Promise<ChangeLine[]> {
  if (!rows.length) return []
  const jobs = await jobsByName()
  const name = (a: string) => {
    if (a === 'me') return 'You'
    if (a === 'outside') return 'Outside Nocha'
    if (a === 'nocha') return 'Nocha'
    if (agentOfDm(a) !== null) {
      // A DM (lib/dm.ts, dm-<agent>): named as its agent now.
      const bot = stmt('SELECT bot_label, bot_icon FROM channels WHERE id = ?').get(a) as { bot_label: string | null; bot_icon: string | null } | undefined
      return `${bot?.bot_icon ?? DEFAULT_AGENT.icon} ${bot?.bot_label ?? DEFAULT_AGENT.label}`
    }
    const j = jobs.get(a)
    if (j) return `${j.icon} ${j.label}`.trim()
    const ch = stmt('SELECT icon, label FROM channels WHERE id = ?').get(a) as { icon: string; label: string } | undefined
    return ch ? `${ch.icon} ${ch.label}` : a
  }
  return rows.map((r) => ({
    id: r.id,
    who: name(r.author),
    how: ['me', 'outside', 'nocha'].includes(r.author) ? '' : (HOW[r.via] ?? ''),
    at: r.at,
    summary: r.summary,
  }))
}

/** A note's news since I last saw it, or null if there's none (or it's mine, or a post). */
export async function newSince(id: string): Promise<NewNote | null> {
  seedOnce()
  const e = refresh().get(id)
  if (!e || isPost(id)) return null
  const seen = seenOf(id)
  if (seen && seen.hash === e.hash) return null
  // Left out as New in notes leaves them out: the note's page and the list agree.
  const rows = newsRows(id, seen)
  return rows.length ? newsOf(e, seen, rows) : null
}

type IndexEntry = NonNullable<ReturnType<ReturnType<typeof refresh>['get']>>
const seenOf = (id: string) => stmt(`SELECT hash, body, seen_at FROM note_seen WHERE note_id = ?`).get(id) as Seen | undefined
/** Changes by someone other than me since I saw it, newest first; not to-dos only moved (tidy-todos.server.ts). */
const othersSince = (id: string, seen: Seen | undefined) => changesOf(id, 50).filter((c) => c.at >= (seen?.seen_at ?? 0) && c.author !== 'me' && c.via !== 'tidy')

/** A line in a card: links as they read, not where they go; a day by its name, and no list mark. */
const cardLine = (l: string) =>
  plainLine(l.replace(/^\s*[-*+] /, '').replace(/\[\[([^[\]|#\n]{1,1000})\]\]/g, (all, id: string) => (dayNamed(id.slice(id.lastIndexOf('/') + 1)) ? noteName(id) : all))).replace(/!?\[([^\]]{0,2000})\]\([^)]{0,4000}\)/g, '$1')

function shownLine({ was, now }: DiffLine): ShownLine {
  if (was === undefined) return { now: [{ t: cardLine(now!) }] }
  if (now === undefined) return { was: [{ t: cardLine(was) }] }
  // Only where a link goes changed: as written, or both would read the same.
  const same = cardLine(was) === cardLine(now)
  return same ? wordDiff(was, now) : wordDiff(cardLine(was), cardLine(now))
}

/** What was done to a note since I saw it, from its two versions. */
function whatChanged(e: IndexEntry, seen: Seen | undefined, rows: NoteChange[]) {
  // Properties aren't lines of its text.
  const text = (body: string) => splitFrontmatter(body).content
  const lines = diffLines(text(seen?.body ?? ''), text(bodyOf(e)))
  const counts = countsOf(lines)
  const mention = mentionedIn(lines)
  const created = !seen
  const moved = lines.length ? undefined : rows.find((c) => c.summary.startsWith('moved from '))
  const did: Did = created ? 'created' : moved ? 'moved' : mention ? 'mention' : didOf(counts)
  const more = mention && mentionWords(mention)
  const words = created
    ? newWords(e.id) + (more ? `, ${more.charAt(0).toLowerCase()}${more.slice(1)}` : '')
    : moved
      ? readSummary(moved.summary, e.id).words
      : (more ?? (countWords(counts).replace(/^./, (c) => c.toUpperCase()) || QUIET))
  // A new heading with lines under it is said by its group.
  const withLines = new Set(lines.filter((l) => !isHeading(l.now ?? l.was!)).map((l) => l.under))
  const told = lines.filter((l) => l.was !== undefined || !isHeading(l.now!) || !withLines.has(l.under))
  const diff: CardNote['diff'] = []
  for (const l of told.slice(0, SHOWN_LINES)) {
    if (diff.at(-1)?.under !== l.under) diff.push({ under: l.under, lines: [] })
    diff.at(-1)!.lines.push(shownLine(l))
  }
  return { did, words, diff, moreDiff: Math.max(0, told.length - SHOWN_LINES) }
}

async function newsOf(e: IndexEntry, seen: Seen | undefined, rows: NoteChange[]): Promise<NewNote> {
  const { added, removed } = lineDiff(seen?.body ?? '', bodyOf(e))
  return {
    id: e.id,
    hash: e.hash,
    title: e.title,
    folder: e.folder,
    changes: await changeLines(rows),
    added: added.slice(0, SHOWN_LINES).map(plainLine),
    more: Math.max(0, added.length - SHOWN_LINES),
    removed,
    at: rows[0].at,
  }
}

const postNotes = () => new Set((stmt(`SELECT note_id FROM messages WHERE note_id IS NOT NULL`).all() as { note_id: string }[]).map((r) => r.note_id))
let posts: Set<string> | null = null
/** A channel's post or a thread's note: its channel shows its news, not New in notes. */
function isPost(id: string) {
  return (posts ?? postNotes()).has(id) || postNoteOfThreadNote(id) !== null
}

/** Copies kept, not news (the daily review's originals: Archive/Daily/<date> (original)). */
const ARCHIVE = 'Archive'
const isArchived = (id: string) => id.startsWith(`${ARCHIVE}/`)

/** How near a post of its a job's change to its channel's notes must be to count as the post's. */
const COVERED_MS = 30 * 60_000
/** A channel's job changing its channel's notes (a lesson's topic note) around a post of its: the post has it. */
function coveredByPost(c: NoteChange) {
  return (
    ownsNote(c.author, c.noteId) &&
    !!stmt(
      `SELECT 1 FROM messages WHERE channel_id = ? AND author = ? AND thread_id IS NULL AND created_at BETWEEN ? AND ?`,
      true,
    ).get(c.author, c.author, c.at - COVERED_MS, c.at + COVERED_MS)
  )
}

/** The changes that are news: others', less Archive/ and what a channel's post already says. */
const newsRows = (id: string, seen: Seen | undefined) => (isArchived(id) ? [] : othersSince(id, seen).filter((c) => !coveredByPost(c)))

type Pending = { e: IndexEntry; seen: Seen | undefined; rows: NoteChange[] }

/**
 * The notes with news, cheaply (no diffs): those someone else changed after my last look, less the
 * ones left out (posts, a job's own notes around its post, Archive/, changed back to what I saw),
 * which are marked seen, so they aren't looked at again on the next count. Notes gone aren't
 * looked at.
 */
function pending(): Pending[] {
  seedOnce()
  const notes = refresh()
  const ids = (
    stmt(
      `SELECT DISTINCT c.note_id AS id FROM note_changes c LEFT JOIN note_seen s ON s.note_id = c.note_id
       WHERE c.author != 'me' AND c.at >= COALESCE(s.seen_at, 0) AND c.note_id IN (SELECT note_id FROM note_state)`,
    ).all() as { id: string }[]
  ).map((r) => r.id)
  posts = postNotes()
  const out: Pending[] = []
  // With the version looked at: one changed since (the walk below and markSeen's differ) stays news.
  const skip: { id: string; hash: string }[] = []
  try {
    for (const id of ids) {
      const e = notes.get(id)
      if (!e) continue
      const seen = seenOf(id)
      // Back as I saw it, or a post (its channel shows it): nothing for New in notes.
      const rows = (seen && seen.hash === e.hash) || isPost(id) ? [] : newsRows(id, seen)
      if (rows.length) out.push({ e, seen, rows })
      else skip.push({ id, hash: e.hash })
    }
  } finally {
    posts = null
  }
  if (skip.length) markSeen(skip)
  return out
}

/** Changes by one writer this close together are one run (a job's run and its after, a stretch in Obsidian). */
const RUN_GAP_MS = 15 * 60_000

/** Pending notes by run: the same writer (and how), each note within RUN_GAP_MS of the next; newest run first. */
function byRun(list: Pending[]): Pending[][] {
  const byWriter = new Map<string, Pending[]>()
  for (const p of list) {
    const k = `${p.rows[0].author}\u0000${p.rows[0].via}`
    byWriter.set(k, [...(byWriter.get(k) ?? []), p])
  }
  const runs: Pending[][] = []
  for (const ps of byWriter.values()) {
    ps.sort((a, b) => b.rows[0].at - a.rows[0].at)
    let run: Pending[] = []
    for (const p of ps) {
      if (run.length && run.at(-1)!.rows[0].at - p.rows[0].at > RUN_GAP_MS) {
        runs.push(run)
        run = []
      }
      run.push(p)
    }
    if (run.length) runs.push(run)
  }
  return runs.sort((a, b) => b[0].rows[0].at - a[0].rows[0].at)
}

/** One run's notes: who changed them (in words: "🗒 Daily review", "after its run"), when, and each note's news. */
export type NewRun = { key: string; who: string; how: string; at: number; says: string; notes: CardNote[] }

/** The runs with news, newest first: New in notes' cards. */
export async function newRuns(): Promise<NewRun[]> {
  const runs = byRun(pending())
  return Promise.all(
    runs.map(async (run) => {
      const last = run[0].rows[0]
      const [line] = await changeLines([last])
      const notes = await Promise.all(run.map(async (p): Promise<CardNote> => ({ ...(await newsOf(p.e, p.seen, p.rows)), ...whatChanged(p.e, p.seen, p.rows) })))
      return {
        key: `${last.author}:${last.via}:${last.at}`,
        who: line.who,
        how: line.how,
        at: last.at,
        says: runSays(notes),
        notes,
      }
    }),
  )
}

/** How many runs have news (the New in notes row's count). Cheap: no diffs. */
export const newRunCount = () => byRun(pending()).length

/** A note in a run of New in notes' list. */
export type ListedNote = {
  id: string
  /** The version now: marking it seen counts only if it's still the one there. */
  hash: string
  title: string
  folder: string
  /** What the run did to it ("Added 3 lines under Log"): the lines themselves are known only until it's seen. */
  did: Did
  words: string
  /** Changed in this run since I last saw it. */
  unseen: boolean
}
/** A run as a row of New in notes' list, seen or not. */
export type ListedRun = { id: number; who: string; how: string; day: string; time: string; says: string; notes: ListedNote[] }

/** The list goes back this far, as Catch up's does; what's unseen, however old. */
const LIST_MS = 30 * 86_400_000
const LIST_MAX = 300

/** Others' changes since `from`, newest first, to notes still there, less what New in notes leaves out. */
function* listedChanges(from: number): Generator<NoteChange> {
  const notes = refresh()
  const inPosts = postNotes()
  const rows = stmt(
    `SELECT id, note_id AS noteId, author, via, at, summary FROM note_changes
     WHERE author != 'me' AND via != 'tidy' AND at >= ? ORDER BY at DESC, id DESC`,
  ).all(from) as NoteChange[]
  for (const c of rows)
    if (notes.has(c.noteId) && !inPosts.has(c.noteId) && postNoteOfThreadNote(c.noteId) === null && !isArchived(c.noteId) && !coveredByPost(c)) yield c
}

/** New in notes' list: the runs that changed notes, seen and not, newest first. */
export async function listedRuns(now = Date.now()): Promise<ListedRun[]> {
  const news = new Map(pending().map((p) => [p.e.id, p]))
  const notes = refresh()
  const cut = now - LIST_MS
  const old = [...news.values()].flatMap((p) => p.rows.filter((c) => c.at < cut))
  const changes = [...listedChanges(cut), ...old].sort((a, b) => b.at - a.at || b.id - a.id)
  // As byRun, but every change counts, not only each note's last: a note may be in several runs.
  const runs: NoteChange[][] = []
  const open = new Map<string, NoteChange[]>()
  for (const c of changes) {
    const k = `${c.author}\u0000${c.via}`
    const run = open.get(k)
    if (run && run.at(-1)!.at - c.at <= RUN_GAP_MS) run.push(c)
    else {
      const next = [c]
      open.set(k, next)
      runs.push(next)
    }
  }
  const unseen = (c: NoteChange) => {
    const p = news.get(c.noteId)
    return !!p && c.at >= (p.seen?.seen_at ?? 0)
  }
  const listed = runs.filter((run, i) => i < LIST_MAX || run.some(unseen))
  const lines = await changeLines(listed.map((run) => run[0]))
  return listed.map((run, i) => {
    const byNote = new Map<string, ListedNote>()
    for (const c of run) {
      const n = byNote.get(c.noteId)
      if (n) {
        n.unseen ||= unseen(c)
        // Changed more than once in the run: new if it began so, or the last change that says something.
        const earlier = readSummary(c.summary, c.noteId)
        if (earlier.did === 'created' || n.did === 'quiet') Object.assign(n, earlier)
        continue
      }
      const e = notes.get(c.noteId)!
      byNote.set(c.noteId, { id: e.id, hash: e.hash, title: e.title, folder: e.folder, ...readSummary(c.summary, c.noteId), unseen: unseen(c) })
    }
    const at = new Date(run[0].at)
    const listedNotes = [...byNote.values()]
    // Its first change's id: the same while the run goes on.
    return { id: run.at(-1)!.id, who: lines[i].who, how: lines[i].how, day: ymd(at), time: hm(at), says: runSays(listedNotes), notes: listedNotes }
  })
}

/** Whether New in notes ever had anything: its row stays on Home from then on. Looked for until found, then kept. */
export function anyNotesNews() {
  if (stored('notes_news_any') !== undefined) return true
  if (listedChanges(0).next().done) return false
  storeOnce('notes_news_any', '1')
  return true
}

/**
 * Every note with news, as New in notes would show them (Mark all read). `before`: only news from
 * before then (a Mark all read sent late, from a phone that was offline: not what came since).
 */
export const newNotesSeen = (before?: number): SeenNote[] =>
  pending()
    .filter((p) => before === undefined || p.rows[0].at <= before)
    .map((p) => ({ id: p.e.id, hash: p.e.hash }))
