// The notes panel's tree (functions/notes.ts getNotesTree), built once and kept until a note, a
// post or a channel changes: a big vault's is megabytes, and it was rebuilt on every page.
import { stmt } from './db.server'
import { canUntag } from './channel-folders.server'
import { NOTES_DIR, allTags, channelAround, channelMarks, folders, hashOf, postFolder, refresh, treeVersion } from './notes.server'
import { postNoteOfThreadNote } from './thread-notes.server'
import type { PostPlace } from './note-view.server'
import type { NoteRef } from '#/lib/note-links'
import { notesChange } from '#/lib/tree-changes'
import type { NotesChange } from '#/lib/tree-changes'

export type NotesTree = ReturnType<typeof buildTree>

// The last tree built, and what it was built from: rebuilt only when what it shows changed (treeVersion),
// or a post or a channel.
// `before`: the notes of the few before it, by their hash, for the pages that hold one of those (treeSince).
const g = globalThis as { __treeCache?: { key: string; tree: NotesTree; hash: string }; __treesBefore?: Map<string, NoteRef[]> }
const BEFORE = 8

function treeKey() {
  const m = stmt(
    `SELECT count(*) AS n, ifnull(max(id), 0) AS top, ifnull(sum(hidden_at IS NOT NULL), 0) AS hidden FROM messages WHERE note_id IS NOT NULL`,
  ).get() as { n: number; top: number; hidden: number }
  const c = stmt(`SELECT ifnull(group_concat(id || ':' || name || ':' || ifnull(folder, ''), '|'), '') AS all_ FROM channels`).get() as { all_: string }
  return `${treeVersion()} ${m.n} ${m.top} ${m.hidden} ${hashOf(c.all_)}`
}

/** The tree, from the cache if nothing it's built from changed; with its hash (the page sends it back). */
export function cachedTree() {
  const key = treeKey()
  let c = g.__treeCache
  if (!c || c.key !== key) {
    const tree = buildTree()
    const hash = hashOf(JSON.stringify(tree))
    if (c && c.hash !== hash) {
      const before = (g.__treesBefore ??= new Map())
      before.delete(c.hash)
      before.set(c.hash, c.tree.notes)
      if (before.size > BEFORE) before.delete(before.keys().next().value!)
    }
    c = g.__treeCache = { key, tree, hash }
  }
  return c
}

/** The tree for a page that holds the one with this hash: its notes only as what changed. Null if that one isn't known any more. */
export function treeSince(have: string): (Omit<NotesTree, 'notes'> & { change: NotesChange }) | null {
  const { notes, ...rest } = cachedTree().tree
  const was = g.__treesBefore?.get(have)
  const change = was && notesChange(was, notes)
  return change ? { ...rest, change } : null
}

/**
 * The panel: every folder (empty ones too) and every note's name; the folders that are channels
 * (fixed: a job's or the Journal, which stay channels); and where each post opens in its channel.
 */
export function buildTree() {
  const notes = [...refresh().values()].map((e) => ({ id: e.id, title: e.title, folder: e.folder, ...(e.aliases.length ? { aliases: e.aliases } : {}) }))
  const rows = stmt(
      `SELECT m.id, m.note_id, c.id AS channelId, c.name, c.folder FROM messages m JOIN channels c ON c.id = m.channel_id
       WHERE m.note_id IS NOT NULL AND m.hidden_at IS NULL`,
    )
    .all() as { id: number; note_id: string; channelId: string; name: string; folder: string | null }[]
  const byNote = new Map(rows.map((r) => [r.note_id, r]))
  const posts: Record<string, PostPlace> = {}
  for (const n of notes) {
    const thread = postNoteOfThreadNote(n.id)
    if (!thread && !channelAround(n.folder) && postFolder(n.id) === null) continue
    const r = byNote.get(thread ?? n.id)
    if (r) posts[n.id] = { channel: r.name, id: r.id, thread: !!thread }
  }
  const named = stmt('SELECT id, name FROM channels WHERE folder = ? COLLATE NOCASE')
  const channels = [...channelMarks().keys()].flatMap((folder) => {
    const c = named.get(folder) as { id: string; name: string } | undefined
    return c ? [{ folder, name: c.name, fixed: !canUntag(c.id) }] : []
  })
  // Not notesVersion: it goes up on every edit, and the tree would be sent again on each (getNotesTree
  // adds it to the answer, outside the hash).
  return { dir: NOTES_DIR, folders: folders(), notes, channels, posts, tags: allTags() }
}
