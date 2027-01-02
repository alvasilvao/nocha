// The index of the notes folder (notes.server.ts says how it works): paths, the walk, the watchers, which
// note a link means, and the folders tagged as channels. Server only.
import { dayOfDaily, isPeriod, setDailyFormat } from '#/lib/daily-name'
import { DM_CHANNEL, OLD_DM_CHANNEL } from '#/lib/dm'
import fs from 'node:fs'
import path from 'node:path'
import { noteSlug, withoutDots } from '#/lib/note-links'
import { tagsOf } from '#/lib/tags'
import { notifiedWithin, notify } from '#/server/bus.server'
import { hashOf } from '#/server/hash.server'
import { knownHash, knownIds, recordChanges, seeding } from '#/server/note-changes.server'
import type { Seen } from '#/server/note-changes.server'
import { searchHashes, updateSearch } from '#/server/notes-search.server'
import { excerpt, IMAGE_IN_NOTE, targetsOf } from '#/server/notes-text.server'
import { aliasesOf } from '#/lib/properties'
import { folders as vaultFolders, notesDir, dailyNaming } from '#/server/paths.server'

export const NOTES_DIR = notesDir()

/** Characters Obsidian doesn't allow in a note's name (they break links), plus path separators. */
const BAD_NAME = /[\\/:*?"<>|#^[\]]/

// ── Paths ────────────────────────────────────────────────────────────────────────────────
// A note's id is its path inside the folder, without '.md': 'Daily/2026-12-13'.

const isHidden = (seg: string) => seg.startsWith('.')

/**
 * Checks a note id from a request and returns its file path. Throws if it could leave the folder. A name
 * Obsidian doesn't allow is let through: a note made outside Nocha can have one (checkNew: Nocha makes none).
 */
export function fileOf(id: string) {
  const segs = id.split('/')
  if (!id || segs.some((s) => !s || s === '.' || s === '..' || isHidden(s) || /[\\\0]/.test(s)))
    throw new Error(`Not a valid note name: ${id}`)
  const file = path.resolve(NOTES_DIR, ...segs) + '.md'
  if (!file.startsWith(NOTES_DIR + path.sep)) throw new Error('Outside the notes folder')
  return file
}

/** Throws if a note that isn't there yet would get a name Obsidian doesn't allow. */
export function checkNew(id: string) {
  if (id.split('/').some((s) => BAD_NAME.test(s)) && !fs.existsSync(fileOf(id))) throw new Error(`Not a valid note name: ${id}`)
}

export function checkTitle(title: string) {
  const t = title.trim()
  if (!t) throw new Error('A note needs a title')
  if (BAD_NAME.test(t)) throw new Error('A title can’t contain \\ / : * ? " < > | # ^ [ ]')
  if (isHidden(t)) throw new Error('A title can’t start with a dot')
  return t
}

export function checkFolder(folder: string) {
  const f = folder.trim().replace(/^\/+|\/+$/g, '')
  if (!f) return ''
  for (const s of f.split('/')) checkTitle(s)
  return f
}

// ── Index ────────────────────────────────────────────────────────────────────────────────

export type Entry = {
  id: string
  title: string // file name
  folder: string // '' at the top
  mtime: number
  size: number
  ino: number // a save by rename makes a new file: seen even within the clock's tick, at the same size
  hash: string // of the content: an edit is saved only over the version it started from
  excerpt: string // its first line with text (excerpt()), for lists
  link: boolean // holds a web link (search's has:link)
  image: boolean // holds an image (has:image)
  targets: string[] // [[link]] targets as written (without #heading / |alias)
  aliases: string[] // its other names (lib/properties.ts aliasesOf)
  tags: string[] // #tags and frontmatter tags, each once (lib/tags.ts)
}

type IndexState = {
  watching: boolean // a watcher is running: an unchanged folder needn't be walked
  dirty: boolean // something changed since the last walk
  lastWalk: number
  version: number // goes up when the index changes (for the cached link lookup)
  namesVersion?: number // goes up when a note is added or gone (for the lookups by name)
  treeVersion?: number // what the notes tree shows changed (treeVersion); missing in a state from before
}
const g = globalThis as unknown as {
  __notes?: Map<string, Entry>
  __notesState?: IndexState
  __noteFolders?: string[]
  __vaultFiles?: string[]
  __channelMarks?: Map<string, string>
  __recentBodies?: Map<string, { hash: string; body: string }>
  __searchHashes?: Map<string, string>
  __linking?: Map<string, Set<string>>
  __notesUnread?: { files: Set<string>; dirs: Set<string> }
}
export const index: Map<string, Entry> = (g.__notes ??= new Map<string, Entry>())
/** A name as links are kept under: the last part of a path, lower case, without .md. */
const linkKey = (target: string) => target.slice(target.lastIndexOf('/') + 1).replace(/(\.md)+$/i, '').toLowerCase()
/** The notes with a link to each name (linkKey), kept as notes change: a note's backlinks without going through every link there is. */
const linking = (g.__linking ??= new Map())
function setLinks(id: string, was: readonly string[], now: readonly string[]) {
  for (const t of was) {
    const from = linking.get(linkKey(t))
    if (from?.delete(id) && !from.size) linking.delete(linkKey(t))
  }
  for (const t of now) {
    const from = linking.get(linkKey(t))
    if (from) from.add(id)
    else linking.set(linkKey(t), new Set([id]))
  }
}
/** The notes that may link to this one: they link to its name, which another note can have too (resolve says which is meant). */
export const linkingTo = (id: string): Entry[] => [...(linking.get(linkKey(id)) ?? [])].flatMap((from) => index.get(from) ?? [])

/**
 * A note's text, from its file: the index keeps none (a vault of 200,000 notes doesn't fit in
 * memory). '' if the file is gone.
 */
export function bodyOf(e: { id: string }) {
  try {
    return fs.readFileSync(fileOf(e.id), 'utf8')
  } catch {
    return ''
  }
}

// The texts last read, so an outside edit can say what it changed (recordChanges' summary): a few
// hundred, not the whole vault. An edit to a note not among them is "changed".
const RECENT = 300
const recent = (g.__recentBodies ??= new Map())
function remember(id: string, hash: string, body: string) {
  recent.delete(id)
  if (body.length > 200_000) return
  recent.set(id, { hash, body })
  if (recent.size > RECENT) recent.delete(recent.keys().next().value!)
}

// A string of its own: a piece cut from a note's text (a link, a tag, the excerpt) otherwise keeps
// the whole text alive in memory.
const own = (s: string) => (s.length < 13 ? s : Buffer.from(s, 'utf8').toString('utf8'))

// Notes written to the search cache since: flushed every SEARCH_BATCH, so a first walk doesn't
// hold a vault's text at once.
const SEARCH_BATCH = 500

export const state = (g.__notesState ??= { watching: false, dirty: true, lastWalk: 0, version: 0, treeVersion: 0 })

/**
 * Notes known to have changed since the last refresh(), by id, when nothing else did: Nocha's own
 * writes, and a watcher's report of one note in a folder it knows. refresh() reads just those, not
 * the whole vault (a walk is a stat of every note: seconds in a big vault, on every autosave).
 */
const pending = ((g as { __notesPending?: Set<string> }).__notesPending ??= new Set<string>())

/** Walk the folder at least this often, in case the watcher missed something. Each change is
 * reported by the watchers, so this is only a net under them. */
const MAX_AGE_MS = 5 * 60_000

/**
 * Goes up whenever the index changes (a note's text, a note or folder added or gone, a channel tag),
 * as of the last refresh(): what's worked out from the notes (posts, to-dos, rendered links) can be
 * kept until it moves.
 */
export const notesVersion = () => state.version

/**
 * Goes up only when what the notes tree shows changes: a note or folder added, gone or renamed, a
 * channel tag, a note's tags. Not on an edit of a note's text, which is every autosave while typing:
 * the tree (megabytes in a big vault) is built and sent again only on this (notes-tree.server.ts).
 */
export const treeVersion = () => state.treeVersion ?? 0
const namesChanged = () => {
  state.namesVersion = (state.namesVersion ?? 0) + 1
}
const treeChanged = () => {
  state.treeVersion = (state.treeVersion ?? 0) + 1
}

/** Nocha changed files: the next refresh() walks the folder (without waiting for the watcher). */
export const markChanged = () => {
  state.dirty = true
}

/** The note in this file changed (Nocha wrote it, or a watcher said so): the next refresh() reads
 * it, and only it unless something else changed too. A file that isn't a note: a walk. */
export function noteChanged(file: string) {
  const rel = path.relative(NOTES_DIR, file)
  if (!rel.endsWith('.md') || rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some(isHidden)) {
    state.dirty = true
    return
  }
  pending.add(rel.slice(0, -3).split(path.sep).join('/'))
}

// What's there but couldn't be read (its permissions, a disk or network folder failing): not gone. What was known
// of it stays, and so do its posts (feeds.server.ts), until a walk can tell.
const unread = () => (g.__notesUnread ??= { files: new Set(), dirs: new Set() })
const under = (dirs: Set<string>, id: string) => dirs.size > 0 && [...dirs].some((d) => !d || id === d || id.startsWith(d + '/'))
/** Whether it can't be told if this note, or folder, is there (as of the last refresh). */
export const isUnread = (id: string) => unread().files.has(id) || under(unread().dirs, id)
const isGone = (e: unknown) => ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')
/** Marks a note as one that couldn't be read; said once. */
function couldntRead(id: string, e: unknown) {
  if (!unread().files.has(id)) console.error(`notes: couldn’t read ${id}, left as it was:`, e instanceof Error ? e.message : e)
  unread().files.add(id)
}

function walk(dir: string, rel: string, out: { id: string; file: string }[], dirs: string[], marks: string[], closed: Set<string>, others: string[]) {
  let items: fs.Dirent[]
  try {
    items = fs.readdirSync(dir, { withFileTypes: true })
  } catch (e) {
    if (isGone(e)) return
    if (!unread().dirs.has(rel)) console.error(`notes: couldn’t read the folder ${rel || '(all of it)'}, left as it was:`, e instanceof Error ? e.message : e)
    closed.add(rel)
    return
  }
  for (const d of items) {
    if (d.name === CHANNEL_MARK && d.isFile()) marks.push(rel)
    if (isHidden(d.name)) continue // .obsidian, .trash, .git
    const relPath = rel ? `${rel}/${d.name}` : d.name
    if (d.isDirectory()) {
      dirs.push(relPath)
      walk(path.join(dir, d.name), relPath, out, dirs, marks, closed, others)
    }
    else if (d.isFile() && d.name.endsWith('.md')) out.push({ id: relPath.slice(0, -3), file: path.join(dir, d.name) })
    else if (d.isFile()) others.push(relPath)
  }
}

let held = false
/** Runs `fn` with the index as it is: for work that may be stopped halfway (time-limit.server.ts), as half an index isn't one. */
export function indexHeld<T>(fn: () => T): T {
  const was = held
  held = true
  try {
    return fn()
  } finally {
    held = was
  }
}

/** Brings the index up to date with the folder and returns it. `force`: walk it even if nothing seems changed. */
export function refresh({ force = false } = {}) {
  if (held) return index
  if (!force && state.watching && !state.dirty && Date.now() - state.lastWalk < MAX_AGE_MS) {
    if (pending.size) refreshSome()
    return index
  }
  pending.clear()
  // Cleared before the walk: a change during it marks the index dirty again.
  state.dirty = false
  try {
    walkAll()
  } catch (e) {
    // Half an index isn't one: the next call walks again.
    state.dirty = true
    throw e
  }
  return index
}

function walkAll() {
  state.lastWalk = Date.now()
  fs.mkdirSync(NOTES_DIR, { recursive: true })
  const found: { id: string; file: string }[] = []
  const dirs: string[] = []
  const marks: string[] = []
  const closed = new Set<string>()
  const others: string[] = []
  walk(NOTES_DIR, '', found, dirs, marks, closed, others)
  g.__vaultFiles = others
  const couldnt = () => [...unread().dirs, '', ...unread().files].sort().join('\n')
  const before = couldnt()
  unread().dirs = closed
  // In a folder that couldn't be read, the folders and channels known before.
  if (closed.size) {
    for (const d of g.__noteFolders ?? []) if (under(closed, d) && !dirs.includes(d)) dirs.push(d)
    for (const f of (g.__channelMarks ?? new Map<string, string>()).keys()) if (under(closed, f) && !marks.includes(f)) marks.push(f)
  }
  dirs.sort((a, b) => a.localeCompare(b))
  if (dirs.join('\n') !== (g.__noteFolders ?? []).join('\n')) {
    state.version++
    treeChanged()
  }
  g.__noteFolders = dirs
  watchFolders(dirs, closed)
  const nextMarks = readChannelMarks(marks, dirs)
  // A folder tagged, untagged or retagged changes which notes are posts: the index counts as changed.
  if (JSON.stringify([...nextMarks]) !== JSON.stringify([...(g.__channelMarks ?? [])])) {
    state.version++
    treeChanged()
  }
  g.__channelMarks = nextMarks
  const seen = new Set<string>()
  const ctx = indexing()
  for (const { id, file } of found) if (indexFile(id, file, ctx) !== 'gone') seen.add(id)
  for (const id of [...unread().files]) if (!seen.has(id)) unread().files.delete(id)
  // One of these can turn out to be gone, which moves nothing else for a note never read.
  if (couldnt() !== before) state.version++
  /** Known, and not there any more: not one in a folder that couldn't be read. */
  const isMissing = (id: string) => !seen.has(id) && !under(closed, id)
  const searchGone = [...ctx.searched.keys()].filter(isMissing)
  flushSearch(ctx.toSearch, searchGone)
  for (const id of index.keys())
    if (isMissing(id)) {
      setLinks(id, index.get(id)!.targets, [])
      index.delete(id)
      namesChanged()
      state.version++
      treeChanged()
    }
  const gone = [...knownIds()].filter(isMissing).map((id) => ({ id, file: path.join(NOTES_DIR, ...id.split('/')) + '.md' }))
  try {
    recordChanges(ctx.changed, gone)
  } catch (e) {
    console.error('notes: recording who changed them failed:', e)
  }
}

type Indexing = { changed: Seen[]; first: boolean; searched: Map<string, string>; toSearch: Parameters<typeof updateSearch>[0] }

function indexing(): Indexing {
  // Notes whose text differs from what note_state last recorded: who changed them (note-changes.server.ts).
  // The first time ever only their hashes are recorded, so no text is kept for that.
  return { changed: [], first: seeding(), searched: (g.__searchHashes ??= searchHashes()), toSearch: [] }
}

/** One note's entry, read again if its file changed (by its time, size and inode). Unread: what was known of it stays. */
function indexFile(id: string, file: string, ctx: Indexing): 'read' | 'gone' | 'unread' {
  let st: fs.Stats
  try {
    st = fs.statSync(file)
  } catch (e) {
    if (isGone(e)) return 'gone'
    couldntRead(id, e)
    return 'unread'
  }
  if (!st.isFile()) return 'gone'
  const { changed, first, searched } = ctx
  const old = index.get(id)
  if (old && old.mtime === st.mtimeMs && old.size === st.size && old.ino === st.ino) {
    unread().files.delete(id)
    return 'read'
  }
  let body: string
  try {
    body = fs.readFileSync(file, 'utf8')
  } catch (e) {
    if (isGone(e)) return 'gone'
    couldntRead(id, e)
    return 'unread'
  }
  unread().files.delete(id)
  const hash = hashOf(body)
  const known = knownHash(id)
  if (known !== hash) {
    const was = recent.get(id)
    changed.push({ id, file, body: first ? null : body, hash, mtime: st.mtimeMs, before: was && was.hash === known ? was.body : undefined })
  }
  remember(id, hash, body)
  state.version++
  const tags = tagsOf(body).map(own)
  const aliases = aliasesOf(body).map(own)
  if (!old || old.tags.join('\n') !== tags.join('\n') || old.aliases.join('\n') !== aliases.join('\n')) treeChanged()
  const slash = id.lastIndexOf('/')
  const title = id.slice(slash + 1)
  const folder = slash < 0 ? '' : id.slice(0, slash)
  const targets = targetsOf(body, folder).map(own)
  setLinks(id, old?.targets ?? [], targets)
  if (!old) namesChanged()
  index.set(id, {
    id,
    title,
    folder,
    mtime: st.mtimeMs,
    size: st.size,
    ino: st.ino,
    hash,
    excerpt: own(excerpt(body)),
    link: /https?:\/\//.test(body),
    image: IMAGE_IN_NOTE.test(body),
    targets,
    aliases,
    tags,
  })
  if (searched.get(id) !== hash) {
    ctx.toSearch.push({ id, hash, title, folder, body })
    if (ctx.toSearch.length >= SEARCH_BATCH) {
      flushSearch(ctx.toSearch, [])
      ctx.toSearch = []
    }
  }
  return 'read'
}

/** refresh() for the notes in `pending` alone. One gone, or new in a folder not known yet: a walk. */
function refreshSome() {
  const ids = [...pending]
  pending.clear()
  const ctx = indexing()
  const known = new Set(g.__noteFolders ?? [])
  for (const id of ids) {
    const slash = id.lastIndexOf('/')
    if (slash >= 0 && !known.has(id.slice(0, slash))) {
      state.dirty = true
      break
    }
    if (indexFile(id, path.join(NOTES_DIR, ...id.split('/')) + '.md', ctx) === 'gone') {
      state.dirty = true
      break
    }
  }
  flushSearch(ctx.toSearch, [])
  try {
    // One of them is a note that was elsewhere: a walk takes out the one it was.
    if (recordChanges(ctx.changed, []).length) state.dirty = true
  } catch (e) {
    console.error('notes: recording who changed them failed:', e)
  }
  if (state.dirty) refresh()
}

function flushSearch(put: Parameters<typeof updateSearch>[0], gone: string[]) {
  const searched = (g.__searchHashes ??= searchHashes())
  try {
    updateSearch(put, gone)
    for (const n of put) searched.set(n.id, n.hash)
    for (const id of gone) searched.delete(id)
  } catch (e) {
    console.error('notes: the search cache failed:', e)
  }
}

/**
 * Marks the index dirty when files change, and tells open pages about changes made outside Nocha
 * (an editor, bin/note, sync) through the usual events. Nocha's own writes already told them.
 *
 * One watcher per folder (the top and each folder in it), not Node's recursive watch: on Linux that
 * one watches each file, and a file replaced by a rename (how Nocha, bin/note and most editors
 * save) was never reported again, so outside edits to the daily note didn't reach open pages. A
 * folder's watcher reports every file in it, replaced or not. The set follows the folders found by
 * each walk (watchFolders); a change walks again soon, so a new folder is watched at once.
 */
type Watchers = { byDir: Map<string, { x: fs.FSWatcher; ino: string }>; timer?: ReturnType<typeof setTimeout>; outside?: boolean; exitHook?: boolean }
const watchers = (): Watchers => ((g as { __notesWatchers?: Watchers }).__notesWatchers ??= { byDir: new Map() })

function onFsEvent(dir: string, name: string | Buffer | null) {
  const n = name ? String(name) : ''
  // Hidden files don't count (.obsidian, .git, Nocha's own temp files), except a folder's channel tag.
  if (n && isHidden(n) && n !== CHANNEL_MARK) return
  // A note: read again by itself. Anything else (a folder, the channel tag, no name): a walk.
  if (n.endsWith('.md')) noteChanged(path.join(NOTES_DIR, ...(dir ? dir.split('/') : []), n))
  else state.dirty = true
  const w = watchers()
  // Just told (Nocha wrote this itself, then notified): no second event for the same change.
  if (!notifiedWithin('notes', 200)) w.outside = true
  clearTimeout(w.timer)
  w.timer = setTimeout(() => {
    // Walked now, not at the next request: a new folder gets its watcher before files land in it.
    try {
      refresh()
    } catch (e) {
      console.error('notes: walking after a change failed:', e)
    }
    if (w.outside) notify('notes')
    w.outside = false
  }, 400).unref()
}

/** `closed`: those that couldn't be read. */
function watchFolders(dirs: string[], closed: Set<string>) {
  const w = watchers()
  if (!w.exitHook) {
    w.exitHook = true
    for (const sig of ['SIGTERM', 'SIGINT'] as const)
      process.once(sig, () => {
        for (const { x } of w.byDir.values()) x.close()
        w.byDir.clear()
      })
  }
  const want = new Set(['', ...dirs])
  // Which folder this is: its inode and when it was made (a new folder can get a freed inode number).
  const inoOf = (dir: string) => {
    try {
      const st = fs.statSync(path.join(NOTES_DIR, ...(dir ? dir.split('/') : [])))
      return `${st.ino}:${st.birthtimeMs}`
    } catch {
      return ''
    }
  }
  // A folder gone, or replaced by another of the same name (removed and made again, renamed back):
  // its watcher still watches the old one.
  for (const [dir, { x, ino }] of w.byDir)
    if (!want.has(dir) || inoOf(dir) !== ino) {
      x.close()
      w.byDir.delete(dir)
    }
  let ok = true
  for (const dir of want) {
    if (w.byDir.has(dir)) continue
    try {
      const ino = inoOf(dir)
      const x = fs.watch(path.join(NOTES_DIR, ...(dir ? dir.split('/') : [])), (_e, name) => onFsEvent(dir, name))
      // Gone (the folder removed or renamed): the next walk sees it and decides again.
      x.on('error', () => {
        x.close()
        if (w.byDir.get(dir)?.x === x) w.byDir.delete(dir)
        state.dirty = true
      })
      x.unref()
      w.byDir.set(dir, { x, ino })
    } catch (e) {
      // One I may not read: nothing in it to watch, and the folder around it says when that changes.
      if (dir && closed.has(dir) && ['EACCES', 'EPERM'].includes((e as NodeJS.ErrnoException).code ?? '')) continue
      ok = false
      if (dir === '') console.error('notes: no watching, walking the folder on every request:', e)
    }
  }
  // Watching stopped somewhere (too many watches, say): walk on every refresh until it's back.
  state.watching = ok
}

/**
 * The note a [[link]] points to, Obsidian's way: by name, ignoring case, anywhere in the folder
 * (the shortest path wins if several notes share a name); a target with a folder ('Daily/2026-12-13')
 * matches the end of the path.
 */
export function resolve(target: string, notes = index): Entry | undefined {
  // é as one character or two (a Mac's file names): the same.
  const t = withoutDots(target.replace(/\.md$/i, '')).toLowerCase().normalize()
  if (!t) return undefined
  const exact = notes.get(target)
  if (exact) return exact
  if (notes === index) return index.get(byPathEnd().get(t) ?? '')
  // Another index (a copy from before a rename): its own map, made once. Not a scan per link: a
  // rename resolves every link of every note against it.
  let ends = otherEnds.get(notes)
  if (!ends) otherEnds.set(notes, (ends = pathEndsOf(notes)))
  return notes.get(ends.get(t) ?? '')
}

const otherEnds = new WeakMap<Map<string, Entry>, Map<string, string>>()

/**
 * The note a page URL names (/notes/<slug>: noteSlug of its id), from the live index. Two notes can
 * share a URL ("To do" and "to-do"): the first by name wins. One map, made again when a note is added
 * or gone, not a sort of every note on each open.
 */
let slugs: { version: number; map: Map<string, string> } | null = null
export function bySlug(slug: string): Entry | undefined {
  const version = state.namesVersion ?? 0
  if (slugs?.version !== version) {
    const map = new Map<string, string>()
    for (const e of index.values()) {
      const k = noteSlug(e.id)
      const had = map.get(k)
      if (had === undefined || e.id.localeCompare(had) < 0) map.set(k, e.id)
    }
    slugs = { version, map }
  }
  return index.get(slugs.map.get(noteSlug(slug)) ?? '')
}

/**
 * For the live index: every end of every note's path ('plan', 'work/plan'), lower case, to the id of
 * the note resolve() picks for it (the shortest path; the first found if equal). Rebuilt when a note is added or gone.
 */
let pathEnds: { version: number; map: Map<string, string> } | null = null
function byPathEnd() {
  const version = state.namesVersion ?? 0
  if (pathEnds?.version === version) return pathEnds.map
  const map = pathEndsOf(index)
  pathEnds = { version, map }
  return map
}

function pathEndsOf(notes: Map<string, Entry>) {
  const map = new Map<string, string>()
  for (const e of notes.values()) {
    const segs = e.id.toLowerCase().normalize().split('/')
    for (let i = 0; i < segs.length; i++) {
      const key = segs.slice(i).join('/')
      const had = map.get(key)
      if (had === undefined || e.id.length < had.length) map.set(key, e.id)
    }
  }
  return map
}

export const folderPath = (folder: string) => path.join(NOTES_DIR, ...folder.split('/'))
// ── Channel folders ────────────────────────────────────────────────────────────────────────────
// A folder shown as a channel (its notes are posts, any number a day) is tagged with a hidden file in it,
// `.channel`, and Nocha shows it as a channel: each note directly in it is a post there
// (server/feeds.server.ts). The tag holds the channel's id (`channel: cycling-night`), so the channel
// moves with its folder. A folder inside a tagged one is part of that channel (its Threads/), never
// a channel itself: only the outermost tag counts. The daily notes' folder (Daily/) is the Journal, tagged or not.

export const CHANNEL_MARK = '.channel'
// '' when they're at the vault's top: no folder is the Journal then, only the notes named by a day (postFolder).
const DAILY = vaultFolders().daily
setDailyFormat(dailyNaming().format)
const ALWAYS_CHANNELS: Record<string, string> = DAILY ? { [DAILY]: 'daily' } : {}

function readChannelMarks(marked: string[], dirs: string[]) {
  const out = new Map<string, string>()
  const all = [...marked.filter(Boolean)]
  for (const f of Object.keys(ALWAYS_CHANNELS)) if (dirs.includes(f) && !all.includes(f)) all.push(f)
  // The daily notes' folder is the Journal, whatever a tag in it says.
  for (const folder of all.sort((a, b) => a.length - b.length)) {
    if ([...out.keys()].some((o) => folder.startsWith(o + '/'))) continue
    if (ALWAYS_CHANNELS[folder]) {
      out.set(folder, ALWAYS_CHANNELS[folder])
      continue
    }
    let id = ''
    try {
      const m = /^\s*channel\s*:\s*(\S+)\s*$/m.exec(fs.readFileSync(path.join(folderPath(folder), CHANNEL_MARK), 'utf8'))
      // The default agent's DM, by the name it had (a folder not moved yet, or back from a backup).
      if (m) id = m[1] === OLD_DM_CHANNEL ? DM_CHANNEL : m[1]
    } catch {}
    out.set(folder, id)
  }
  return out
}

/** The folders that are channels, each with the channel id in its tag ('' if it names none). As of the last refresh. */
export const channelMarks = () => g.__channelMarks ?? new Map<string, string>()

/** Whether a folder ('Jobs/Football', 'Daily') is a channel. */
export const isChannelFolder = (folder: string) => channelMarks().has(folder)

/**
 * The folder of the channel a note is a post in, or null. A note right in a channel's folder is; the Journal's are the days,
 * in any folder in its own ('' when that's the vault's top), and what else is right in it but a week's, a month's or a year's note.
 */
export function postFolder(id: string): string | null {
  const folder = id.slice(0, Math.max(0, id.lastIndexOf('/')))
  if (folder !== DAILY && isChannelFolder(folder)) return folder
  if (dayOfDaily(id, DAILY)) return DAILY
  return folder && isChannelFolder(folder) && !isPeriod(id) ? folder : null
}

/** The channel a folder belongs to, itself or a folder it's inside ('Jobs/Football' for 'Jobs/Football/Threads'), or null. */
export const channelAround = (folder: string) => {
  for (const f of channelMarks().keys()) if (folder === f || folder.startsWith(f + '/')) return f
  return null
}

/** Every folder in the notes folder, empty ones too (as of the last refresh). */
export const folders = () => g.__noteFolders ?? []

/** Every file in the notes folder that isn't a note (pictures, PDFs), by its path there (as of the last refresh). */
export const vaultFiles = () => g.__vaultFiles ?? []
