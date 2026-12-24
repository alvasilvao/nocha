// Notes as pages show them: one with its links and changes, a tag's, and search's (functions/notes.ts). Server only.
import { readingView } from './article.server'
import { stmt } from './db.server'
import { readStamp } from './hash.server'
import { changesOf } from './note-changes.server'
import { allTags, backlinksOf, bodyOf, bySlug, hashOf, linkLines, notesTagged, refresh, searchNotes, tagLines } from './notes.server'
import type { NoteEntry, NoteHit } from './notes.server'
import { changeLines, newSince } from './notes-new.server'
import type { ChangeLine, NewNote } from './notes-new.server'
import { noteReminders } from './reminders.server'
import { postNoteOfThreadNote } from './threads.server'
import { hasFilters, notesApply, parseSearch } from '#/lib/search-query'
import { cleanTag, isUnder, tagKey } from '#/lib/tags'

type NoteSummary = { id: string; title: string; folder: string; when: string; excerpt: string }

const DAY_MS = 86_400_000
const startOfDay = (t: number) => new Date(t).setHours(0, 0, 0, 0)

function when(t: number) {
  const diff = Math.round((startOfDay(Date.now()) - startOfDay(t)) / DAY_MS)
  if (diff === 0) return new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  if (diff === 1) return 'Yesterday'
  if (diff < 7) return new Date(t).toLocaleDateString('en-GB', { weekday: 'short' })
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: diff > 300 ? 'numeric' : undefined })
}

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
function postOf(noteId: string): PostPlace | undefined {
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
  /** Each note, its other tags, and its lines that carry the tag (none if it's in the frontmatter). */
  notes: (NoteSummary & { tags: string[]; lines: string[] })[]
}

/** A tag's page: its notes (with the nested tags'), newest first. Null if it isn't a tag's name. */
export function tagView(asked: string): TagView | null {
  const want = cleanTag(asked)
  if (!want) return null
  const all = allTags()
  const tag = all.find((t) => tagKey(t.tag) === tagKey(want))?.tag ?? want
  const nested = all.filter((t) => tagKey(t.tag) !== tagKey(tag) && isUnder(t.tag, tag))
  return { tag, nested, notes: notesTagged(tag).map((e) => ({ ...summary(e), tags: e.tags, lines: tagLines(bodyOf(e), tag) })) }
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
  article: { url: string; site: string; html: string } | null
  id: string
  title: string
  folder: string
  body: string
  hash: string
  /** When it was read, to order versions (lib/note-version.ts). */
  at: number
  when: string
  /** Each note linking here, with its lines that do (none if the link is only in the frontmatter). */
  backlinks: (NoteSummary & { lines: string[] })[]
  /** Where the note shows in Nocha when it's a channel's post (Jobs/Cycling/2026-12-13 → #cycling), or its thread's note. */
  post?: PostPlace
  /** Who changed it, newest first (server/note-changes.server.ts). */
  changes: ChangeLine[]
  /** When "Remind me" brings it back (ms). */
  reminderAt: number | null
  /** What's new since my last visit (someone else's changes), or null. */
  news: NewNote | null
}

/** A note by its URL path (`noteSlug`: lower case, dashes for spaces), or null if there's none. */
export async function noteView(slug: string): Promise<NoteView | null> {
  const notes = refresh()
  // Two notes can share a URL ("To do" and "to-do"); the first by name wins (bySlug).
  const e = notes.get(slug) ?? bySlug(slug)
  if (!e) return null
  // From the file as it is now, with its own hash: the base an edit is saved over.
  const body = bodyOf(e)
  return {
    id: e.id,
    title: e.title,
    folder: e.folder,
    body,
    article: readingView(e.id, body),
    hash: hashOf(body),
    at: readStamp(),
    when: when(e.mtime),
    backlinks: backlinksOf(e.id).map((b) => ({ ...summary(b), lines: linkLines(bodyOf(b), e.id) })),
    post: postOf(e.id),
    reminderAt: noteReminders()[e.id] ?? null,
    changes: await changeLines(changesOf(e.id, 15)),
    news: await newSince(e.id),
  }
}
