// Server functions for the Notes pages. Logic in server/note-view.server.ts, note-actions.server.ts, notes.server.ts.
import { createServerFn } from '@tanstack/react-start'
import { setChannel as setChannelOn } from '#/server/channel-folders.server'
import { syncFeeds } from '#/server/feeds.server'
import { renderMarkdown } from '#/server/markdown.server'
import { addQuote, makeNote, markQuote, moveFolderTo, moveNoteTo, remakeNote, saveBody, sawNotes } from '#/server/note-actions.server'
import { checkClash, recordConflict } from '#/server/note-conflicts.server'
import { nameNow } from '#/server/note-moves.server'
import { findFiles, findNotes, folderView, noteView, tagView } from '#/server/note-view.server'
import { checkFolder, createFolder, createNote, freeName, notesVersion, refresh, trashFolder, trashNote } from '#/server/notes.server'
import type { SeenNote } from '#/server/notes-new.server'
import { cachedTree, treeSince } from '#/server/notes-tree.server'
import type { NotesTree } from '#/server/notes-tree.server'
import type { NotesChange } from '#/lib/tree-changes'
import { keyFrom, once } from '#/server/once.server'
import { undoable } from '#/server/undo-reads.server'
import { noteTemplates, templateFor } from '#/server/note-templates.server'
import { ensureDaily, startToday } from '#/server/periodic.server'
import { checkPasted } from '#/server/written.server'
import { noteOpened, postOpened } from '#/server/recent-notes.server'
import { setNoteReminder } from '#/server/reminders.server'
import { saveAsNote } from '#/server/save-note.server'
import { touchNote } from '#/server/tidy-todos.server'
import { linkMention, unlinkMention, unlinkedMentions } from '#/server/unlinked.server'
import { emptyTrash, listTrash, restoreTrashed } from '#/server/trash.server'
import { MAX_BLOCK_CHARS, MAX_CARDS, cardMarkdown } from '#/lib/drawn-blocks'

export type { NoteHit } from '#/server/notes.server'
export type { FileRef, FolderSort, FolderView, NoteView, PostPlace, TagView } from '#/server/note-view.server'

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string }

/** Turns an expected failure (bad name, conflict) into a result the page can show. */
function attempt<T extends object>(fn: () => T): Result<T> {
  try {
    return { ok: true, ...fn() }
  } catch (e) {
    if (e instanceof Error) return { ok: false, error: e.message }
    throw e
  }
}

// A vault bigger than this sends no tree with the first page; the page asks for it right after
// (__root.tsx), so a phone sees the page first. Measured: 1.2 MB at 10,000 notes, 5.7 MB at 50,000.
export const TREE_WITH_PAGE = 3000

// version: notesVersion, which goes up when any note changes, so open editors refresh their quotes
// (getEmbeds); sent even when the tree is the same.
export type TreeAnswer = NotesTree & { hash: string; version: number; partial?: boolean }
/** The tree again, its notes as what changed in the one the page holds. */
export type TreeChange = Omit<NotesTree, 'notes'> & { change: NotesChange; hash: string; version: number }

/**
 * The panel's tree (buildTree). `have`: the hash of the tree the page already holds; if it's still
 * the same, only `{ same: true }` comes back, not megabytes again on every page change. `first`: for
 * the page as first sent; a big vault's tree then comes after (TREE_WITH_PAGE).
 * `changes`: the page can take what changed in the notes it holds (a page from before this can't).
 */
export const getNotesTree = createServerFn({ method: 'GET' })
  .validator((d: unknown) => {
    const o = (d && typeof d === 'object' ? d : {}) as { have?: unknown; first?: unknown; changes?: unknown }
    return { have: typeof o.have === 'string' ? o.have.slice(0, 64) : undefined, first: o.first === true, changes: o.changes === true }
  })
  .handler(async ({ data }): Promise<TreeAnswer | TreeChange | { same: true; hash: string; version: number }> => {
    syncFeeds()
    refresh()
    const c = cachedTree()
    const version = notesVersion()
    if (data.have && data.have === c.hash) return { same: true, hash: c.hash, version }
    const since = data.have && data.changes ? treeSince(data.have) : null
    if (since) return { ...since, hash: c.hash, version }
    if (data.first && c.tree.notes.length > TREE_WITH_PAGE)
      return { ...c.tree, notes: [], posts: {}, hash: '', version, partial: true }
    return { ...c.tree, hash: c.hash, version }
  })

/**
 * Quotes for the note editor: each `![[target]]` as the card a post shows it as (markdown.server.ts
 * embed), by target; a table or a callout, by its markdown (lib/drawn-blocks.ts).
 */
export const getEmbeds = createServerFn({ method: 'POST' })
  .validator((targets: string[]) => (Array.isArray(targets) ? targets.slice(0, MAX_CARDS).map(String).filter((t) => t.length <= MAX_BLOCK_CHARS) : []))
  .handler(async ({ data }): Promise<Record<string, string>> => {
    refresh()
    return Object.fromEntries(data.map((t) => [t, renderMarkdown(cardMarkdown(t))]))
  })

/** A tag's page: its notes (with the nested tags'), newest first or by name. Null if it isn't a tag's name. */
export const getTagged = createServerFn({ method: 'GET' })
  .validator((d: { tag: string; sort?: string }) => ({ tag: String(d?.tag ?? '').slice(0, 200), sort: d?.sort === 'name' ? ('name' as const) : ('changed' as const) }))
  .handler(async ({ data }) => tagView(data.tag, data.sort))

/** A folder's page: the folders and notes in it. Null if there's no folder at that address. */
export const getFolder = createServerFn({ method: 'GET' })
  .validator((d: { slug: string; sort?: string }) => ({ slug: String(d?.slug ?? '').slice(0, 1000), sort: d?.sort === 'name' ? ('name' as const) : ('changed' as const) }))
  .handler(async ({ data }) => folderView(data.slug, data.sort))

/** Files (not notes) by name, anywhere under a folder: its page's box. */
export const getFilesNamed = createServerFn({ method: 'GET' })
  .validator((d: { path: string; q: string }) => ({ path: String(d?.path ?? '').slice(0, 1000), q: String(d?.q ?? '').slice(0, 200) }))
  .handler(async ({ data }) => findFiles(data.path, data.q))

/** Shows a folder as a channel (on: tags it), or as a plain folder again (off). */
export const setChannel = createServerFn({ method: 'POST' })
  .validator((d: { folder: string; on: boolean }) => ({ folder: String(d.folder ?? ''), on: Boolean(d.on) }))
  .handler(async ({ data }) => attempt(() => ({ channel: setChannelOn(checkFolder(data.folder), data.on) })))

/** Notes for Search: words and filters. */
export const searchNotes = createServerFn({ method: 'GET' })
  .validator((q: string) => String(q ?? '').slice(0, 200))
  .handler(async ({ data: q }) => findNotes(q))

/** A note by its URL path (`noteSlug`: lower case, dashes for spaces), or null if there's none. */
export const getNote = createServerFn({ method: 'GET' })
  .validator((slug: string) => String(slug ?? ''))
  .handler(async ({ data: slug }) => noteView(slug))

/** A note by name (e.g. from a [[link]] to a note not written yet). A periodic id gets its template. */
export const newNote = createServerFn({ method: 'POST' })
  .validator((d: { folder?: string; title: string; template?: string }) => ({
    folder: String(d.folder ?? ''),
    title: String(d.title ?? ''),
    template: d.template ? String(d.template) : undefined,
  }))
  .handler(async ({ data }) =>
    attempt(() => ({ id: makeNote(data.folder, data.title, data.template) })),
  )

/** A note that's gone, made again with what was typed in it and not saved. */
export const putNoteBack = createServerFn({ method: 'POST' })
  .validator((d: { id: string; body: string }) => ({ id: String(d.id), body: String(d.body) }))
  .handler(async ({ data }) => attempt(() => ({ id: remakeNote(data.id, data.body) })))

/** The notes that say this one's name without a link to it. */
export const getUnlinked = createServerFn({ method: 'GET' })
  .validator((id: string) => String(id ?? '').slice(0, 1000))
  .handler(async ({ data }) => unlinkedMentions(data))

const lineOf = (d: { from: string; line: number; raw: string }) => ({ from: String(d?.from ?? '').slice(0, 1000), line: Math.max(0, Math.trunc(Number(d?.line) || 0)), raw: String(d?.raw ?? '') })

/** Links the name in one of their lines. */
export const linkUnlinked = createServerFn({ method: 'POST' })
  .validator((d: { id: string; from: string; line: number; raw: string }) => ({ id: String(d?.id ?? '').slice(0, 1000), ...lineOf(d) }))
  .handler(async ({ data }) => attempt(() => linkMention(data.id, data.from, data.line, data.raw)))

/** Its Undo: `raw` is the line now, `was` as it was. */
export const undoLinkUnlinked = createServerFn({ method: 'POST' })
  .validator((d: { from: string; line: number; raw: string; was: string }) => ({ ...lineOf(d), was: String(d?.was ?? '') }))
  .handler(async ({ data }) => attempt(() => (unlinkMention(data.from, data.line, data.raw, data.was), {})))

/** What /template lists. */
export const getNoteTemplates = createServerFn({ method: 'GET' }).handler(async () => noteTemplates())

/** A template's text, filled in for the note it goes in. */
export const getTemplateText = createServerFn({ method: 'GET' })
  .validator((d: { template: string; note: string }) => ({ template: String(d?.template ?? '').slice(0, 1000), note: String(d?.note ?? '').slice(0, 1000) }))
  .handler(async ({ data }) => attempt(() => ({ text: templateFor(data.template, data.note) })))

/** "Save as note" on a message. */
export const saveMessageNote = createServerFn({ method: 'POST' })
  .validator((messageId: number) => Number(messageId))
  .handler(async ({ data }) => attempt(() => ({ id: saveAsNote(data) })))

/** Every notes folder, for "Move to folder" (components/FolderPicker.tsx). */
export const getFolders = createServerFn({ method: 'GET' }).handler(async () => {
  refresh()
  return cachedTree().tree.folders
})

/** A new empty note called "Untitled" (or "Untitled 2", ...) in a folder, to be named in place. */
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
    once(data.key, () => attempt(() => ({ id: addQuote(data.text, data.id) }))),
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
  .handler(async ({ data }) => markQuote(data.id, data.text, data.line))

/** The page: this daily note is being read or written in, so its to-dos stay where they are for now (server/tidy-todos.server.ts). */
export const noteInUse = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => ({ id: String(d.id).slice(0, 300) }))
  .handler(async ({ data }) => touchNote(nameNow(data.id)))

export const saveNoteBody = createServerFn({ method: 'POST' })
  .validator((d: { id: string; body: string; baseHash: string; baseBody?: string; pasted?: number; key?: string; dev?: string; build?: string }) => ({
    id: String(d.id),
    key: keyFrom(d.key),
    body: String(d.body),
    baseHash: String(d.baseHash),
    baseBody: typeof d.baseBody === 'string' ? d.baseBody : undefined,
    pasted: checkPasted(d.pasted),
    dev: typeof d.dev === 'string' ? d.dev : undefined,
    build: typeof d.build === 'string' ? d.build : undefined,
  }))
  .handler(async ({ data }) => saveBody(data))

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
    attempt(() => moveNoteTo(data.id, data.folder, data.title)),
  )

export const deleteNote = createServerFn({ method: 'POST' })
  .validator((id: string) => String(id))
  .handler(async ({ data: id }) => attempt(() => ({ undo: trashNote(id) })))

/** Renames or moves a folder (and everything in it). */
export const moveFolder = createServerFn({ method: 'POST' })
  .validator((d: { from: string; to: string }) => ({ from: String(d.from ?? ''), to: String(d.to ?? '') }))
  .handler(async ({ data }): Promise<Result<{ folder: string; linksUpdated: number }>> => {
    try {
      return { ok: true, ...await moveFolderTo(data.from, data.to) }
    } catch (e) {
      if (e instanceof Error) return { ok: false, error: e.message }
      throw e
    }
  })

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
 * undoKey: kept, so undoMarkedRead (functions/channels.ts) can put it back.
 */
export const markNotesSeen = createServerFn({ method: 'POST' })
  .validator((d: { notes: SeenNote[]; opened?: boolean; undoKey?: string } | string[]) => {
    const list = Array.isArray(d) ? d : Array.isArray(d?.notes) ? d.notes : []
    return { notes: list.slice(0, 500).map(seenNote), opened: !Array.isArray(d) && d?.opened === true, undoKey: Array.isArray(d) ? undefined : keyFrom(d?.undoKey) }
  })
  .handler(async ({ data }) => {
    const ids = data.notes.map((n) => (typeof n === 'string' ? n : n.id))
    undoable(data.undoKey, () => sawNotes(data.notes, data.opened), ids)
    return { ok: true }
  })

/** I opened this note (its id) or post (its message's id): on top of Recent (hooks/use-note-opened.ts). */
export const markOpened = createServerFn({ method: 'POST' })
  .validator((d: string | number) => (typeof d === 'number' ? d : String(d ?? '').slice(0, 300)))
  .handler(async ({ data }) => {
    if (typeof data === 'number') postOpened(data)
    else noteOpened(data)
    return { ok: true }
  })

/** "Remind me" about a note: a push at dueAt (ms), or never (null). */
export const remindNote = createServerFn({ method: 'POST' })
  .validator((d: { id: string; dueAt: number | null }) => ({ id: String(d.id), dueAt: d.dueAt === null ? null : Number(d.dueAt) }))
  .handler(async ({ data }) => attempt(() => setNoteReminder(data.id, data.dueAt)))
