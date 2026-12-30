// Notes as pages show them: one with its links and changes, a tag's, and search's (functions/notes.ts). Server only.
import fs from 'node:fs'
import { readingView, savedOfArticle } from './article.server'
import { fileUrl, servableFile } from './attachments.server'
import { stmt } from './db.server'
import { drawnOf } from './drawn-blocks.server'
import { noteHtml } from './note-html.server'
import { readStamp } from './hash.server'
import { changesOf } from './note-changes.server'
import { movedFrom } from './note-moves.server'
import { allTags, backlinksOf, bodyOf, bySlug, channelMarks, folders, hashOf, linkLines, notesTagged, refresh, searchNotes, tagLines, vaultFiles } from './notes.server'
import type { NoteEntry, NoteHit } from './notes.server'
import { changeLines, newSince } from './notes-new.server'
import type { ChangeLine, NewNote } from './notes-new.server'
import { noteReminders } from './reminders.server'
import { postNoteOfThreadNote } from './thread-notes.server'
import { shortWhen } from '#/lib/dates'
import { nameHas } from '#/lib/find-names'
import { hasFilters, notesApply, parseSearch } from '#/lib/search-query'
import { noteSlug } from '#/lib/note-links'
import { cleanTag, isUnder, tagKey } from '#/lib/tags'

type NoteSummary = { id: string; title: string; folder: string; when: string; excerpt: string }

const when = (t: number) => shortWhen(t, { year: true })

const summary = (e: NoteEntry): NoteSummary => ({
  id: e.id,
  title: e.title,
  folder: e.folder,
  when: when(e.mtime),
  excerpt: e.excerpt,
})

/** Where a post opens in Nocha: its channel, at it (thread: its thread). */
export type PostPlace = { channel: string; id: number; thread: boolean }

/** The channel post a note is (or whose thread it holds), if any. */
export function postOf(noteId: string): PostPlace | undefined {
  const thread = postNoteOfThreadNote(noteId)
  const row = stmt('SELECT m.id, c.name FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.note_id = ? AND m.hidden_at IS NULL')
    .get(thread ?? noteId) as { id: number; name: string } | undefined
  return row ? { channel: row.name, id: row.id, thread: !!thread } : undefined
}

export type TagView = {
  /** As first written in the notes (#Idea and #idea are one tag), or as asked if no note has it. */
  tag: string
  /** Tags nested in it (#sport/cycling in #sport), with their counts. */
  nested: { tag: string; count: number }[]
  /** Each note, and its first lines that carry the tag (none if it's in the frontmatter). */
  notes: (NoteSummary & { lines: string[] })[]
  /** How many notes have it: the page gets the first TAG_NOTES. */
  total: number
}

/** Each one listed is read, for its lines. */
const TAG_NOTES = 300

/** A tag's page: its notes (with the nested tags'), newest first or by name. Null if it isn't a tag's name. */
export function tagView(asked: string, sort: FolderSort = 'changed'): TagView | null {
  const want = cleanTag(asked)
  if (!want) return null
  const all = allTags()
  const tag = all.find((t) => tagKey(t.tag) === tagKey(want))?.tag ?? want
  const nested = all.filter((t) => tagKey(t.tag) !== tagKey(tag) && isUnder(t.tag, tag))
  const tagged = notesTagged(tag)
  if (sort === 'name') tagged.sort((a, b) => byName(a.title, b.title))
  return {
    tag,
    nested,
    notes: tagged.slice(0, TAG_NOTES).map((e) => ({ ...summary(e), lines: tagLines(bodyOf(e), tag, 3) })),
    total: tagged.length,
  }
}

export type FolderSort = 'changed' | 'name'
/** A picture, a PDF or any other file kept with the notes. `url`: where it opens. */
export type FileRef = { path: string; name: string; folder: string; url: string; size: number; when: string }
export type FolderView = {
  /** '' at the top. */
  path: string
  name: string
  /** The channel it is, if it's one. */
  channel?: string
  /** The folders in it, with how many notes are anywhere inside, and other files if there are any. */
  folders: { path: string; count: number; files?: number; channel: boolean }[]
  notes: (NoteSummary & { post?: PostPlace })[]
  /** How many notes it has itself: the page gets the first FOLDER_NOTES. */
  total: number
  /** Its files that aren't notes, the first FOLDER_NOTES of `totalFiles`. */
  files: FileRef[]
  totalFiles: number
}

const FOLDER_NOTES = 300
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const isDated = (s: string) => /^\d{4}-/.test(s)
/** A–Z; two named by a date, the newest first (as in the notes tree). */
const byName = (a: string, b: string) => (isDated(a) && isDated(b) ? collator.compare(b, a) : collator.compare(a, b))

const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)

/** These files as the page lists them; one that's gone, or that isn't served, is left out. */
function fileRefs(paths: string[]): (FileRef & { mtime: number })[] {
  return paths.flatMap((p) => {
    try {
      const real = servableFile(p)
      if (!real) return []
      const st = fs.statSync(real)
      return [{ path: p, name: baseOf(p), folder: p.slice(0, Math.max(0, p.lastIndexOf('/'))), url: fileUrl(p), size: st.size, when: when(st.mtimeMs), mtime: st.mtimeMs }]
    } catch {
      return []
    }
  })
}
const sent = ({ mtime: _, ...f }: FileRef & { mtime: number }): FileRef => f

/** The files anywhere under a folder ('' is the top) with every word typed in their name, by name: up to 100. */
export function findFiles(path: string, q: string): FileRef[] {
  if (!q.trim()) return []
  refresh()
  const has = nameHas(q)
  const hits = vaultFiles().filter((f) => (!path || f.startsWith(`${path}/`)) && has(baseOf(f)))
  return fileRefs(hits.sort((a, b) => byName(baseOf(a), baseOf(b))).slice(0, 100)).map(sent)
}

/** The folder at an address (noteSlug of its path; '' is the top); null if there's none. */
export function folderAt(slug: string): string | null {
  const want = noteSlug(slug.replace(/^\/+|\/+$/g, ''))
  // Two can share an address, as notes can ("To do" and "to-do"): the first by name.
  return want === '' ? '' : (folders().filter((f: string) => noteSlug(f) === want).sort()[0] ?? null)
}

/** A folder's page, by its address; null if there's none. */
export function folderView(slug: string, sort: FolderSort): FolderView | null {
  const all = refresh()
  const path = folderAt(slug)
  if (path === null) return null
  const under = path ? `${path}/` : ''
  const inside = folders().filter((f: string) => f.startsWith(under) && !f.slice(under.length).includes('/'))
  const counts = new Map<string, number>(inside.map((f: string) => [f, 0]))
  const notes: NoteEntry[] = []
  for (const e of all.values()) {
    if (e.folder === path) notes.push(e)
    else if (e.folder.startsWith(under)) {
      const child = under + e.folder.slice(under.length).split('/')[0]
      counts.set(child, (counts.get(child) ?? 0) + 1)
    }
  }
  const own: string[] = []
  const filesIn = new Map<string, number>()
  for (const f of vaultFiles()) {
    if (!f.startsWith(under)) continue
    const rest = f.slice(under.length)
    const slash = rest.indexOf('/')
    if (slash < 0) own.push(f)
    else {
      const child = under + rest.slice(0, slash)
      filesIn.set(child, (filesIn.get(child) ?? 0) + 1)
    }
  }
  const files = fileRefs(own).sort((a, b) => (sort === 'name' ? 0 : b.mtime - a.mtime) || byName(a.name, b.name))
  notes.sort((a, b) => (sort === 'name' ? 0 : b.mtime - a.mtime) || byName(a.title, b.title))
  const marks = channelMarks()
  const channel = marks.has(path) ? (stmt('SELECT name FROM channels WHERE folder = ? COLLATE NOCASE', true).get(path) as string | undefined) : undefined
  return {
    path,
    name: path.split('/').pop() || 'Notes',
    channel,
    folders: [...counts].sort((a, b) => byName(a[0], b[0])).map(([p, count]) => ({ path: p, count, ...(filesIn.has(p) ? { files: filesIn.get(p) } : {}), channel: marks.has(p) })),
    notes: notes.slice(0, FOLDER_NOTES).map((e) => ({ ...summary(e), post: postOf(e.id) })),
    total: notes.length,
    files: files.slice(0, FOLDER_NOTES).map(sent),
    totalFiles: files.length,
  }
}

/** When these notes changed and their first lines, by id (Starred); one that's gone is left out. */
export function noteLines(ids: string[]): Record<string, { when: string; excerpt: string }> {
  const all = refresh()
  return Object.fromEntries(
    ids.flatMap((id) => {
      const e = all.get(id)
      return e ? [[id, { when: when(e.mtime), excerpt: e.excerpt }]] : []
    }),
  )
}

/** Search's words and filters (lib/search-query.ts), on notes: from: and has:reaction/thread/reminder leave notes out. */
function notesSearch(q: string) {
  const query = parseSearch(q)
  if (!notesApply(query)) return []
  if (!hasFilters(query)) return searchNotes(query.words)
  return searchNotes(query.words, 50, {
    in: query.in,
    after: query.after,
    before: query.before,
    link: query.has.includes('link'),
    image: query.has.includes('image'),
  })
}

/** Search's notes. A thread's note (<channel folder>/Threads/<post>) opens its thread, not the note editor. */
export const findNotes = (q: string): (NoteHit & { thread?: { channel: string; postId: number } })[] =>
  notesSearch(q).map((h) => {
    const post = postNoteOfThreadNote(h.id) ? postOf(h.id) : undefined
    return post ? { ...h, thread: { channel: post.channel, postId: post.id } } : h
  })

export type NoteView = {
  /** A saved article (Read later): how the reading view shows it. */
  article: { url: string; site: string; html: string; saved: ReturnType<typeof savedOfArticle> } | null
  id: string
  title: string
  folder: string
  body: string
  /** Its tables, callouts and cards, drawn (drawn-blocks.server.ts). */
  drawn?: Record<string, string>
  /** All of it, drawn: shown until its editor is here (note-html.server.ts). */
  html?: string
  hash: string
  /** When it was read, to order versions (lib/note-version.ts). */
  at: number
  when: string
  /** Each note linking here, with its lines that do (none if the link is only in the frontmatter). */
  backlinks: (NoteSummary & { lines: string[] })[]
  /** Where the note shows in Nocha when it's a channel's post (Jobs/Cycling/2026-12-13 → ~cycling), or its thread's note. */
  post?: PostPlace
  /** Who changed it, newest first (server/note-changes.server.ts). */
  changes: ChangeLine[]
  /** When "Remind me" brings it back (ms). */
  reminderAt: number | null
  /** What's new since my last visit (someone else's changes), or null. */
  news: NewNote | null
}

/** A note by its URL path (`noteSlug`: lower case, dashes for spaces), or by one it had before Nocha renamed it; null if there's none. */
export async function noteView(slug: string): Promise<NoteView | null> {
  const notes = refresh()
  // Two notes can share a URL ("To do" and "to-do"); the first by name wins (bySlug).
  const e = notes.get(slug) ?? bySlug(slug) ?? notes.get(movedFrom(slug) ?? '')
  if (!e) return null
  // From the file as it is now, with its own hash: the base an edit is saved over.
  const body = bodyOf(e)
  const article = readingView(e.id, body)
  return {
    id: e.id,
    title: e.title,
    folder: e.folder,
    body,
    // An article is read, not written in.
    ...(!article && { drawn: drawnOf(body), html: noteHtml(body, e.title) }),
    article: article && { ...article, saved: savedOfArticle(e.id, article.url) },
    hash: hashOf(body),
    at: readStamp(),
    when: when(e.mtime),
    backlinks: backlinksOf(e.id).map((b) => ({ ...summary(b), lines: linkLines(bodyOf(b), e.id, b.folder) })),
    post: postOf(e.id),
    reminderAt: noteReminders()[e.id] ?? null,
    changes: await changeLines(changesOf(e.id, 15)),
    news: await newSince(e.id),
  }
}
