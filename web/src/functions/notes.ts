// Server functions for the Notes pages. Bodies run on the server only.
import { readingView } from '#/server/article.server'
import { saveAsNote } from '#/server/save-note.server'
import { createServerFn } from '@tanstack/react-start'
import {
  Conflict,
  allTags,
  appendNote,
  backlinksOf,
  bodyOf,
  bySlug,
  checkFolder,
  channelAround,
  channelMarks,
  checkTitle,
  createFolder,
  createNote,
  freeName,
  hashOf,
  linkLines,
  notesVersion,
  notesTagged,
  readNoteFile,
  tagLines,
  refresh,
  renameFolder,
  renameNote,
  saveNote,
  searchNotes as search,
  trashFolder,
  trashNote,
} from '#/server/notes.server'
import { readStamp } from '#/server/hash.server'
import { emptyTrash, listTrash, restoreTrashed } from '#/server/trash.server'
import type { NoteEntry, NoteHit } from '#/server/notes.server'
import { keepOldNameAsAlias } from '#/server/page-aliases.server'
import { ensureDaily, fillTemplate, parseDaily, readTemplate, startToday } from '#/server/periodic.server'
import { stmt } from '#/server/db.server'
import { cachedTree } from '#/server/notes-tree.server'
import type { NotesTree } from '#/server/notes-tree.server'
import { nameNow } from '#/server/note-moves.server'
import { touchNote } from '#/server/tidy-todos.server'
import { keyFrom, markSent, once, wasSent } from '#/server/once.server'
import { changesOf } from '#/server/note-changes.server'
import { checkClash, recordConflict } from '#/server/note-conflicts.server'
import { changeLines, markSeen, newSince, type ChangeLine, type NewNote, type SeenNote } from '#/server/notes-new.server'
import { postNoteOfThreadNote } from '#/server/threads.server'
import { setChannel as setChannelOn, syncFeeds } from '#/server/feeds.server'
import { anchorQuote } from '#/lib/blocks'
import { cleanTag, isUnder, tagKey } from '#/lib/tags'
import { renderMarkdown } from '#/server/markdown.server'
import { hasFilters, notesApply, parseSearch } from '#/lib/search-query'
import { noteTarget, readNotificationsAbout } from '#/server/notifications.server'
import { clearDueNoteReminder, noteReminders, setNoteReminder } from '#/server/reminders.server'

type NoteSummary = { id: string; title: string; folder: string; when: string; excerpt: string }
export type Result<T> = ({ ok: true } & T) | { ok: false; error: string }
export type { NoteHit }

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

/** Turns an expected failure (bad name, conflict) into a result the page can show. */
function attempt<T extends object>(fn: () => T): Result<T> {
  try {
    return { ok: true, ...fn() }
  } catch (e) {
    if (e instanceof Error) return { ok: false, error: e.message }
    throw e
  }
}

const joinId = (folder: string, title: string) => (folder ? `${folder}/${title}` : title)

/** Where a post opens in Nocha: its channel, at it (thread: its thread). */
export type PostPlace = { channel: string; id: number; thread: boolean }

// A vault bigger than this sends no tree with the first page; the page asks for it right after
// (__root.tsx), so a phone sees the page first. Measured: 1.2 MB at 10,000 notes, 5.7 MB at 50,000.
export const TREE_WITH_PAGE = 3000

// version: notesVersion, which goes up when any note changes, so open editors refresh their quotes
// (getEmbeds); sent even when the tree is the same.
export type TreeAnswer = NotesTree & { hash: string; version: number; partial?: boolean }

/**
 * The panel's tree (buildTree). `have`: the hash of the tree the page already holds; if it's still
 * the same, only `{ same: true }` comes back, not megabytes again on every page change. `first`: for
 * the page as first sent; a big vault's tree then comes after (TREE_WITH_PAGE).
 */
export const getNotesTree = createServerFn({ method: 'GET' })
  .validator((d: unknown) => {
    const o = (d && typeof d === 'object' ? d : {}) as { have?: unknown; first?: unknown }
    return { have: typeof o.have === 'string' ? o.have.slice(0, 64) : undefined, first: o.first === true }
  })
  .handler(async ({ data }): Promise<TreeAnswer | { same: true; hash: string; version: number }> => {
    syncFeeds()
    refresh()
    const c = cachedTree()
    const version = notesVersion()
    if (data.have && data.have === c.hash) return { same: true, hash: c.hash, version }
    if (data.first && c.tree.notes.length > TREE_WITH_PAGE)
      return { ...c.tree, notes: [], posts: {}, hash: '', version, partial: true }
    return { ...c.tree, hash: c.hash, version }
  })


/**
 * Quotes for the note editor: each `![[target]]` as the card a post shows it as (markdown.server.ts
 * embed), by target.
 */
export const getEmbeds = createServerFn({ method: 'POST' })
  .validator((targets: string[]) => (Array.isArray(targets) ? targets.slice(0, 100).map((t) => String(t).slice(0, 300)) : []))
  .handler(async ({ data }): Promise<Record<string, string>> => {
    refresh()
    return Object.fromEntries(data.map((t) => [t, renderMarkdown(`![[${t}]]`)]))
  })

export type TagView = {
  /** As first written in the notes (#Idea and #idea are one tag), or as asked if no note has it. */
  tag: string
  /** Tags nested in it (#sport/cycling in #sport), with their counts. */
  nested: { tag: string; count: number }[]
  /** Each note, its other tags, and its lines that carry the tag (none if it's in the frontmatter). */
  notes: (NoteSummary & { tags: string[]; lines: string[] })[]
}

/** A tag's page: its notes (with the nested tags'), newest first. Null if it isn't a tag's name. */
export const getTagged = createServerFn({ method: 'GET' })
  .validator((tag: string) => String(tag ?? '').slice(0, 200))
  .handler(async ({ data }): Promise<TagView | null> => {
    const want = cleanTag(data)
    if (!want) return null
    const all = allTags()
    const tag = all.find((t) => tagKey(t.tag) === tagKey(want))?.tag ?? want
    const nested = all.filter((t) => tagKey(t.tag) !== tagKey(tag) && isUnder(t.tag, tag))
    return { tag, nested, notes: notesTagged(tag).map((e) => ({ ...summary(e), tags: e.tags, lines: tagLines(bodyOf(e), tag) })) }
  })

/** Shows a folder as a channel (on: tags it), or as a plain folder again (off). */
export const setChannel = createServerFn({ method: 'POST' })
  .validator((d: { folder: string; on: boolean }) => ({ folder: String(d.folder ?? ''), on: Boolean(d.on) }))
  .handler(async ({ data }) => attempt(() => ({ channel: setChannelOn(checkFolder(data.folder), data.on) })))

/** Search's words and filters (lib/search-query.ts), on notes: from: and has:reaction/thread/reminder leave notes out. */
function notesSearch(q: string) {
  const query = parseSearch(q)
  if (!notesApply(query)) return []
  if (!hasFilters(query)) return search(query.words)
  return search(query.words, 50, {
    in: query.in,
    after: query.after,
    before: query.before,
    link: query.has.includes('link'),
    image: query.has.includes('image'),
  })
}

export const searchNotes = createServerFn({ method: 'GET' })
  .validator((q: string) => String(q ?? '').slice(0, 200))
  .handler(async ({ data: q }): Promise<(NoteHit & { thread?: { channel: string; postId: number } })[]> =>
    // A thread's note (<channel folder>/Threads/<post>) opens its thread, not the note editor.
    notesSearch(q).map((h) => {
      const post = postNoteOfThreadNote(h.id)
      const row = post
        ? (stmt('SELECT m.id, c.name FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.note_id = ? AND m.hidden_at IS NULL')
            .get(post) as { id: number; name: string } | undefined)
        : undefined
      return row ? { ...h, thread: { channel: row.name, postId: row.id } } : h
    }),
  )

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
  post?: { channel: string; id: number; thread: boolean }
  /** Who changed it, newest first (server/note-changes.server.ts). */
  changes: ChangeView[]
  /** What's new since my last visit (someone else's changes), or null. */
  /** When "Remind me" brings it back (ms). */
  reminderAt: number | null
  news: NewNote | null
}

export type ChangeView = ChangeLine

async function changeViews(noteId: string): Promise<ChangeView[]> {
  return changeLines(changesOf(noteId, 15))
}

/** The channel post a note is (or whose thread it holds), if any. */
function postOf(noteId: string): NoteView['post'] {
  const thread = postNoteOfThreadNote(noteId)
  const row = stmt('SELECT m.id, c.name FROM messages m JOIN channels c ON c.id = m.channel_id WHERE m.note_id = ? AND m.hidden_at IS NULL')
    .get(thread ?? noteId) as { id: number; name: string } | undefined
  return row ? { channel: row.name, id: row.id, thread: !!thread } : undefined
}

/** A note by its URL path (`noteSlug`: lower case, dashes for spaces), or null if there's none. */
export const getNote = createServerFn({ method: 'GET' })
  .validator((slug: string) => String(slug ?? ''))
  .handler(async ({ data: slug }): Promise<NoteView | null> => {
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
      changes: await changeViews(e.id),
      news: await newSince(e.id),
    }
  })

/** A note by name (e.g. from a [[link]] to a note not written yet). A periodic id gets its template. */
export const newNote = createServerFn({ method: 'POST' })
  .validator((d: { folder?: string; title: string; template?: string }) => ({
    folder: String(d.folder ?? ''),
    title: String(d.title ?? ''),
    template: d.template ? String(d.template) : undefined,
  }))
  .handler(async ({ data }) =>
    attempt(() => {
      const title = checkTitle(data.title)
      const id = joinId(checkFolder(data.folder), title)
      const day = parseDaily(id)
      if (day && !data.template) return { id: ensureDaily(day) }
      let body = ''
      if (data.template) {
        const tpl = readTemplate(data.template)
        if (tpl === null) throw new Error(`No template called “${data.template}”`)
        body = fillTemplate(tpl, title)
      }
      return { id: createNote(id, body) }
    }),
  )

/** A new empty note called "Untitled" (or "Untitled 2", ...) in a folder, to be named in place. */
/** "Save as note" on a message. */
export const saveMessageNote = createServerFn({ method: 'POST' })
  .validator((messageId: number) => Number(messageId))
  .handler(async ({ data }) => attempt(() => ({ id: saveAsNote(data) })))

/** Every notes folder, for "Move to folder" (components/FolderPicker.tsx). */
export const getFolders = createServerFn({ method: 'GET' }).handler(async () => {
  refresh()
  return cachedTree().tree.folders
})

export const newUntitled = createServerFn({ method: 'POST' })
  .validator((folder: string) => String(folder ?? ''))
  .handler(async ({ data }) => attempt(() => ({ id: createNote(freeName(checkFolder(data)), '') })))

export const newFolder = createServerFn({ method: 'POST' })
  .validator((folder: string) => String(folder ?? ''))
  .handler(async ({ data }) => attempt(() => ({ folder: createFolder(data) })))

/** Nocha was opened, or its notes just set up: today's note, if it isn't there yet. */
export const makeToday = createServerFn({ method: 'POST' }).handler(async () => ({ id: startToday() }))

/** Today's note, created from the daily template if needed. */
export const openToday = createServerFn({ method: 'POST' }).handler(async () => ({ id: ensureDaily() }))

/** A quote (lib/quote.ts quoteMarkdown) at the end of a note, after a blank line: today's note if none is given. */
export const saveQuote = createServerFn({ method: 'POST' })
  .validator((d: { text: string; id?: string; key?: string }) => ({ text: String(d.text ?? '').slice(0, 20_000), id: d.id ? String(d.id) : undefined, key: keyFrom(d.key) }))
  .handler(async ({ data }) =>
    once(data.key, () => attempt(() => {
      if (!data.text.trim()) throw new Error('Nothing to quote')
      const id = data.id ?? ensureDaily()
      if (readNoteFile(id) === null) throw new Error('That note is gone')
      appendNote(id, '\n' + data.text)
      return { id }
    })),
  )

/**
 * The line in a note a quote starts on, marked so a link can point at it (lib/blocks.ts anchorQuote):
 * what goes after `#`, or null if it can't be found. `line`: where it's thought to be (a note editor's).
 */
export const markQuoted = createServerFn({ method: 'POST' })
  .validator((d: { id: string; text: string; line?: number }) => ({
    id: String(d.id ?? ''),
    text: String(d.text ?? '').slice(0, 20_000),
    line: Number.isSafeInteger(d.line) ? Number(d.line) : undefined,
  }))
  .handler(async ({ data }): Promise<{ ref: string | null }> => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = readNoteFile(data.id)
      if (current === null) return { ref: null }
      const a = anchorQuote(current, data.text, data.line)
      if (!a) return { ref: null }
      if (a.body === current) return { ref: a.ref }
      try {
        saveNote(data.id, a.body, hashOf(current))
        return { ref: a.ref }
      } catch (e) {
        // Changed between the read and the write (an autosave): read again.
        if (!(e instanceof Conflict)) throw e
      }
    }
    return { ref: null }
  })

/** The page: this daily note is being read or written in, so its to-dos stay where they are for now (server/tidy-todos.server.ts). */
export const noteInUse = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: String(d.id).slice(0, 300) }))
  .handler(async ({ data }) => touchNote(nameNow(data.id)))

export const saveNoteBody = createServerFn({ method: 'POST' })
  .validator((d: { id: string; body: string; baseHash: string; baseBody?: string; key?: string; dev?: string; build?: string }) => ({
    id: String(d.id),
    key: keyFrom(d.key),
    body: String(d.body),
    baseHash: String(d.baseHash),
    baseBody: typeof d.baseBody === 'string' ? d.baseBody : undefined,
    dev: typeof d.dev === 'string' ? d.dev : undefined,
    build: typeof d.build === 'string' ? d.build : undefined,
  }))
  .handler(
    // ok, `body`: what the file holds now; not the text sent when it was merged with a change made elsewhere.
    async ({ data }): Promise<
      { ok: true; id: string; hash: string; body: string; at: number } | { ok: false; id: string; error: string; current: { body: string; hash: string; at: number } | null }
    > => {
      // Renamed since, on another device: into the note by its new name (`id`).
      const id = nameNow(data.id)
      // Sent again because its answer never came: it's in the file, with whatever changed since.
      const there = wasSent(data.key) ? readNoteFile(id) : null
      if (there !== null) return { ok: true, id, hash: hashOf(there), body: there, at: readStamp() }
      try {
        const saved = saveNote(id, data.body, data.baseHash, data.baseBody)
        markSent(data.key)
        return { ok: true, id, ...saved, at: readStamp() }
      } catch (e) {
        if (!(e instanceof Error)) throw e
        // On a conflict, send what's in the file now, so both versions can be shown.
        let current: { body: string; hash: string; at: number } | null = null
        if (e instanceof Conflict) {
          recordConflict({ at: Date.now(), note: id, where: 'save', why: e.why ?? 'clash', dev: data.dev, build: data.build, clash: e.clash })
          const body = readNoteFile(id)
          if (body !== null) current = { body, hash: hashOf(body), at: readStamp() }
        }
        return { ok: false, id, error: e.message, current }
      }
    },
  )

/** A conflict the page found itself (a draft left on the device, a change arriving during a save): logged. */
export const reportNoteConflict = createServerFn({ method: 'POST' })
  .validator((d: { id: string; where: 'draft' | 'typing'; why: 'clash' | 'no-base'; clash?: unknown; dev?: string; build?: string }) => ({
    id: String(d.id).slice(0, 300),
    where: d.where === 'typing' ? ('typing' as const) : ('draft' as const),
    why: d.why === 'no-base' ? ('no-base' as const) : ('clash' as const),
    clash: checkClash(d.clash),
    dev: typeof d.dev === 'string' ? d.dev : undefined,
    build: typeof d.build === 'string' ? d.build : undefined,
  }))
  .handler(async ({ data }) => {
    recordConflict({ at: Date.now(), note: data.id, where: data.where, why: data.why, dev: data.dev, build: data.build, clash: data.clash })
  })

export const moveNote = createServerFn({ method: 'POST' })
  .validator((d: { id: string; folder: string; title: string }) => ({
    id: String(d.id),
    folder: String(d.folder ?? ''),
    title: String(d.title ?? ''),
  }))
  .handler(async ({ data }) =>
    attempt(() => {
      const newId = joinId(checkFolder(data.folder), data.title === data.id.slice(data.id.lastIndexOf('/') + 1) ? data.title : checkTitle(data.title))
      const linksUpdated = renameNote(data.id, newId)
      keepOldNameAsAlias(data.id, newId)
      return { id: newId, linksUpdated }
    }),
  )

export const deleteNote = createServerFn({ method: 'POST' })
  .validator((id: string) => String(id))
  .handler(async ({ data: id }) => attempt(() => ({ undo: trashNote(id) })))

/** Renames or moves a folder (and everything in it). */
export const moveFolder = createServerFn({ method: 'POST' })
  .validator((d: { from: string; to: string }) => ({ from: String(d.from ?? ''), to: String(d.to ?? '') }))
  .handler(async ({ data }) =>
    attempt(() => {
      const to = checkFolder(data.to)
      // A channel can't go inside another (its tag would stop counting, and its posts leave it).
      const from = checkFolder(data.from)
      const holdsChannel = [...channelMarks().keys()].some((f) => f === from || f.startsWith(from + '/'))
      const around = channelAround(to.includes('/') ? to.slice(0, to.lastIndexOf('/')) : '')
      if (holdsChannel && around) throw new Error(`${around} is a channel: a channel can’t go inside another`)
      const linksUpdated = renameFolder(from, to)
      syncFeeds()
      return { folder: to, linksUpdated }
    }),
  )

export const deleteFolder = createServerFn({ method: 'POST' })
  .validator((folder: string) => String(folder ?? ''))
  .handler(async ({ data }) => attempt(() => ({ undo: trashFolder(data) })))

/** What's in the trash, newest first (the Trash page). */
export const getTrash = createServerFn({ method: 'GET' }).handler(async () => listTrash())

/** Back from the trash (the Trash page, and the "Deleted" toast's Undo). */
export const restoreFromTrash = createServerFn({ method: 'POST' })
  .validator((name: string) => String(name ?? ''))
  .handler(async ({ data }) => attempt(() => restoreTrashed(data)))

/** Deletes these for good. */
export const emptyNotesTrash = createServerFn({ method: 'POST' })
  .validator((names: string[]) => (Array.isArray(names) ? names.map(String) : []))
  .handler(async ({ data }) => attempt(() => ({ gone: emptyTrash(data) })))

const seenNote = (n: unknown): SeenNote =>
  typeof n === 'object' && n !== null
    ? { id: String((n as { id?: unknown }).id ?? ''), hash: typeof (n as { hash?: unknown }).hash === 'string' ? (n as { hash: string }).hash : undefined }
    : String(n)

/**
 * I've seen these notes, each in the version shown (its hash): the note page on arrival and on
 * leaving (opened: true), New in notes' Mark seen. A plain list of ids is an older page's (New in
 * notes, queued offline). Only a note opened reads its to-do alerts: a card seen isn't the to-do read.
 */
export const markNotesSeen = createServerFn({ method: 'POST' })
  .validator((d: { notes: SeenNote[]; opened?: boolean } | string[]) => {
    const list = Array.isArray(d) ? d : Array.isArray(d?.notes) ? d.notes : []
    return { notes: list.slice(0, 500).map(seenNote), opened: !Array.isArray(d) && d?.opened === true }
  })
  .handler(async ({ data }) => {
    markSeen(data.notes)
    // A to-do alert's note opened: the alert is read too.
    if (data.opened) {
      const ids = data.notes.map((n) => (typeof n === 'string' ? n : n.id))
      readNotificationsAbout(ids.map(noteTarget))
      ids.forEach(clearDueNoteReminder)
    }
    return { ok: true }
  })

/** "Remind me" about a note: a push at dueAt (ms), or never (null). */
export const remindNote = createServerFn({ method: 'POST' })
  .validator((d: { id: string; dueAt: number | null }) => ({ id: String(d.id), dueAt: d.dueAt === null ? null : Number(d.dueAt) }))
  .handler(async ({ data }) => attempt(() => (setNoteReminder(data.id, data.dueAt), {})))
