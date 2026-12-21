// Notes: a folder of markdown files (NOTES_DIR, default ~/notes) in Obsidian's format, so
// Obsidian can open it as a vault as it stands. The files are the source of truth; the index
// here (titles, links, backlinks) is in memory. A file watcher says when something changed; only
// then does refresh() walk the folder again (a stat per file, a read only for changed ones). Without
// a watcher, or after MAX_AGE_MS, it walks anyway. Server only.
import { hashOf } from '#/server/hash.server'
import { mergeOrClash, type Clash } from '#/lib/merge3'
import { claimMove, claimWrite, knownIds, knownHash, recordChanges, seeding, type Seen } from '#/server/note-changes.server'
import { fold, matchNotes, searchHashes, updateSearch } from '#/server/notes-search.server'
import fs from 'node:fs'
import path from 'node:path'
import { notifiedWithin, notify } from '#/server/bus.server'
import { escapeHtml } from '#/lib/html'
import { noteSlug } from '#/lib/note-links'
import { inlineTags, isUnder, tagKey, tagsOf } from '#/lib/tags'
import { blockIdOf, stripBlockId } from '#/lib/blocks'
import { folders as vaultFolders, notesDir } from '#/server/paths.server'
import { dropFolderStars, dropNoteStar, renameFolderStars, renameNoteStar } from '#/server/stars.server'

export const NOTES_DIR = notesDir()

/** Characters Obsidian doesn't allow in a note's name (they break links), plus path separators. */
const BAD_NAME = /[\\/:*?"<>|#^[\]]/

// ── Paths ────────────────────────────────────────────────────────────────────────────────
// A note's id is its path inside the folder, without '.md': 'Daily/2026-12-13'.

const isHidden = (seg: string) => seg.startsWith('.')

/** Checks a note id from a request and returns its file path. Throws if it could leave the folder. */
export function fileOf(id: string) {
  const segs = id.split('/')
  if (!id || segs.some((s) => !s || s === '.' || s === '..' || isHidden(s) || BAD_NAME.test(s)))
    throw new Error(`Not a valid note name: ${id}`)
  const file = path.resolve(NOTES_DIR, ...segs) + '.md'
  if (!file.startsWith(NOTES_DIR + path.sep)) throw new Error('Outside the notes folder')
  return file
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

type Entry = {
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
  tags: string[] // #tags and frontmatter tags, each once (lib/tags.ts)
}

type IndexState = {
  watching: boolean // a watcher is running: an unchanged folder needn't be walked
  dirty: boolean // something changed since the last walk
  lastWalk: number
  version: number // goes up when the index changes (for the cached link lookup)
  treeVersion?: number // what the notes tree shows changed (treeVersion); missing in a state from before
}
const g = globalThis as unknown as {
  __notes?: Map<string, Entry>
  __notesState?: IndexState
  __noteFolders?: string[]
  __channelMarks?: Map<string, string>
  __recentBodies?: Map<string, { hash: string; body: string }>
  __searchHashes?: Map<string, string>
}
const index: Map<string, Entry> = (g.__notes ??= new Map<string, Entry>())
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

const state = (g.__notesState ??= { watching: false, dirty: true, lastWalk: 0, version: 0, treeVersion: 0 })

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
const treeChanged = () => {
  state.treeVersion = (state.treeVersion ?? 0) + 1
}

/** Nocha changed files: the next refresh() walks the folder (without waiting for the watcher). */
export const markChanged = () => {
  state.dirty = true
}

/** The note in this file changed (Nocha wrote it, or a watcher said so): the next refresh() reads
 * it, and only it unless something else changed too. A file that isn't a note: a walk. */
function noteChanged(file: string) {
  const rel = path.relative(NOTES_DIR, file)
  if (!rel.endsWith('.md') || rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep).some(isHidden)) {
    state.dirty = true
    return
  }
  pending.add(rel.slice(0, -3).split(path.sep).join('/'))
}

export { hashOf }

const WIKILINK = /(!?)\[\[([^\]\n]+?)\]\]/g

/** Splits 'Note#Heading|shown' into its parts. */
function parseLink(inner: string) {
  const [target, alias] = splitOnce(inner, '|')
  const [note, heading] = splitOnce(target, '#')
  return { note: note.trim(), heading: heading?.trim(), alias: alias?.trim() }
}
function splitOnce(s: string, sep: string): [string, string | undefined] {
  const i = s.indexOf(sep)
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + 1)]
}

function targetsOf(body: string) {
  const out = new Set<string>()
  for (const m of stripCode(body).matchAll(WIKILINK)) {
    const { note } = parseLink(m[2])
    if (note) out.add(note)
  }
  // [text](Other%20note.md): only relative links ending in .md count, as in Obsidian.
  for (const m of stripCode(body).matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(m[1])) continue
    let href = m[1]
    try {
      href = decodeURIComponent(href)
    } catch {}
    const note = splitOnce(href, '#')[0]
    if (/\.md$/i.test(note)) out.add(note)
  }
  return [...out]
}

/** Code blocks and inline code don't hold links. */
const CODE = /```[\s\S]*?```|`[^`\n]*`/g
const stripCode = (s: string) => s.replace(CODE, '')
/** Applies `edit` to the text outside code blocks and inline code, which stay as they are. */
const outsideCode = (s: string, edit: (text: string) => string) =>
  s.split(new RegExp(`(${CODE.source})`)).map((part, i) => (i % 2 ? part : edit(part))).join('')

/** A path in a markdown link: encoded, parentheses too (one would end the link). */
const encodePath = (p: string) =>
  p.split('/').map((s) => encodeURIComponent(s).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/')

/**
 * A note's text with its links pointed elsewhere, for a rename: `to` gets each link's target (without
 * .md, #heading or |alias) and gives the new one, or null to leave the link as it is. Both kinds, as in
 * Obsidian: [[Note#Heading|shown]] and [shown](Folder/Old%20name.md#Heading) (pictures too). Not in code.
 */
function retargetLinks(body: string, to: (target: string) => string | null) {
  return outsideCode(body, (text) => text
    .replace(WIKILINK, (all: string, bang: string, inner: string) => {
      const [target, alias] = splitOnce(inner, '|')
      const [note, heading] = splitOnce(target, '#')
      const now = note.trim() ? to(note.trim()) : null
      if (now === null) return all
      return `${bang}[[${now}${heading !== undefined ? '#' + heading : ''}${alias !== undefined ? '|' + alias : ''}]]`
    })
    .replace(/(\[[^\]\n]*\]\()([^)\s]+)\)/g, (all: string, head: string, href: string) => {
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return all // http:, mailto:, ...
      let target = href
      try {
        target = decodeURIComponent(href)
      } catch {}
      const [file, heading] = splitOnce(target, '#')
      const note = file.replace(/\.md$/i, '')
      const now = note ? to(note) : null
      if (now === null) return all
      return `${head}${encodePath(now)}${file.slice(note.length)}${heading !== undefined ? '#' + encodeURIComponent(heading) : ''})`
    }))
}

function walk(dir: string, rel: string, out: { id: string; file: string }[], dirs: string[], marks: string[]) {
  let items: fs.Dirent[]
  try {
    items = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const d of items) {
    if (d.name === CHANNEL_MARK && d.isFile()) marks.push(rel)
    if (isHidden(d.name)) continue // .obsidian, .trash, .git
    const relPath = rel ? `${rel}/${d.name}` : d.name
    if (d.isDirectory()) {
      dirs.push(relPath)
      walk(path.join(dir, d.name), relPath, out, dirs, marks)
    }
    else if (d.isFile() && d.name.endsWith('.md')) out.push({ id: relPath.slice(0, -3), file: path.join(dir, d.name) })
  }
}

/** Brings the index up to date with the folder and returns it. `force`: walk it even if nothing seems changed. */
export function refresh({ force = false } = {}) {
  if (!force && state.watching && !state.dirty && Date.now() - state.lastWalk < MAX_AGE_MS) {
    if (pending.size) refreshSome()
    return index
  }
  pending.clear()
  // Cleared before the walk: a change during it marks the index dirty again.
  state.dirty = false
  state.lastWalk = Date.now()
  fs.mkdirSync(NOTES_DIR, { recursive: true })
  const found: { id: string; file: string }[] = []
  const dirs: string[] = []
  const marks: string[] = []
  walk(NOTES_DIR, '', found, dirs, marks)
  dirs.sort((a, b) => a.localeCompare(b))
  if (dirs.join('\n') !== (g.__noteFolders ?? []).join('\n')) {
    state.version++
    treeChanged()
  }
  g.__noteFolders = dirs
  watchFolders(dirs)
  const nextMarks = readChannelMarks(marks, dirs)
  // A folder tagged, untagged or retagged changes which notes are posts: the index counts as changed.
  if (JSON.stringify([...nextMarks]) !== JSON.stringify([...(g.__channelMarks ?? [])])) {
    state.version++
    treeChanged()
  }
  g.__channelMarks = nextMarks
  const seen = new Set<string>()
  const ctx = indexing()
  for (const { id, file } of found) {
    seen.add(id)
    indexFile(id, file, ctx)
  }
  const searchGone = [...ctx.searched.keys()].filter((id) => !seen.has(id))
  flushSearch(ctx.toSearch, searchGone)
  for (const id of index.keys())
    if (!seen.has(id)) {
      index.delete(id)
      state.version++
      treeChanged()
    }
  const gone = [...knownIds()].filter((id) => !seen.has(id)).map((id) => ({ id, file: path.join(NOTES_DIR, ...id.split('/')) + '.md' }))
  try {
    recordChanges(ctx.changed, gone)
  } catch (e) {
    console.error('notes: recording who changed them failed:', e)
  }
  return index
}

type Indexing = { changed: Seen[]; first: boolean; searched: Map<string, string>; toSearch: Parameters<typeof updateSearch>[0] }

function indexing(): Indexing {
  // Notes whose text differs from what note_state last recorded: who changed them (note-changes.server.ts).
  // The first time ever only their hashes are recorded, so no text is kept for that.
  return { changed: [], first: seeding(), searched: (g.__searchHashes ??= searchHashes()), toSearch: [] }
}

/** One note's entry, read again if its file changed (by its time, size and inode). False: it isn't there. */
function indexFile(id: string, file: string, ctx: Indexing): boolean {
  let st: fs.Stats
  try {
    st = fs.statSync(file)
  } catch {
    return false
  }
  if (!st.isFile()) return false
  const { changed, first, searched } = ctx
  const old = index.get(id)
  if (old && old.mtime === st.mtimeMs && old.size === st.size && old.ino === st.ino) return true
  const body = fs.readFileSync(file, 'utf8')
  const hash = hashOf(body)
  const known = knownHash(id)
  if (known !== hash) {
    const was = recent.get(id)
    changed.push({ id, file, body: first ? null : body, hash, mtime: st.mtimeMs, before: was && was.hash === known ? was.body : undefined })
  }
  remember(id, hash, body)
  state.version++
  const tags = tagsOf(body).map(own)
  if (!old || old.tags.join('\n') !== tags.join('\n')) treeChanged()
  const slash = id.lastIndexOf('/')
  const title = id.slice(slash + 1)
  const folder = slash < 0 ? '' : id.slice(0, slash)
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
    targets: targetsOf(body).map(own),
    tags,
  })
  if (searched.get(id) !== hash) {
    ctx.toSearch.push({ id, hash, title, folder, body })
    if (ctx.toSearch.length >= SEARCH_BATCH) {
      flushSearch(ctx.toSearch, [])
      ctx.toSearch = []
    }
  }
  return true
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
    if (!indexFile(id, path.join(NOTES_DIR, ...id.split('/')) + '.md', ctx)) {
      state.dirty = true
      break
    }
  }
  flushSearch(ctx.toSearch, [])
  try {
    recordChanges(ctx.changed, [])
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

function watchFolders(dirs: string[]) {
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
  const t = target.replace(/\.md$/i, '').replace(/^\/+/, '').toLowerCase()
  if (!t) return undefined
  const exact = notes.get(target)
  if (exact) return exact
  if (notes === index) return byPathEnd().get(t)
  // Another index (a copy from before a rename): its own map, made once. Not a scan per link: a
  // rename resolves every link of every note against it.
  let ends = otherEnds.get(notes)
  if (!ends) otherEnds.set(notes, (ends = pathEndsOf(notes)))
  return ends.get(t)
}

const otherEnds = new WeakMap<Map<string, Entry>, Map<string, Entry>>()

/**
 * The note a page URL names (/notes/<slug>: noteSlug of its id), from the live index. Two notes can
 * share a URL ("To do" and "to-do"): the first by name wins. One map per index version, not a sort
 * of every note on each open.
 */
let slugs: { version: number; map: Map<string, Entry> } | null = null
export function bySlug(slug: string): Entry | undefined {
  if (slugs?.version !== state.version) {
    const map = new Map<string, Entry>()
    for (const e of index.values()) {
      const k = noteSlug(e.id)
      const had = map.get(k)
      if (!had || e.id.localeCompare(had.id) < 0) map.set(k, e)
    }
    slugs = { version: state.version, map }
  }
  return slugs.map.get(noteSlug(slug))
}

/**
 * For the live index: every end of every note's path ('plan', 'work/plan'), lower case, to the note
 * resolve() picks for it (the shortest path; the first found if equal). Rebuilt when the index changes.
 */
let pathEnds: { version: number; map: Map<string, Entry> } | null = null
function byPathEnd() {
  if (pathEnds?.version === state.version) return pathEnds.map
  const map = pathEndsOf(index)
  pathEnds = { version: state.version, map }
  return map
}

function pathEndsOf(notes: Map<string, Entry>) {
  const map = new Map<string, Entry>()
  for (const e of notes.values()) {
    const segs = e.id.toLowerCase().split('/')
    for (let i = 0; i < segs.length; i++) {
      const key = segs.slice(i).join('/')
      const had = map.get(key)
      if (!had || e.id.length < had.id.length) map.set(key, e)
    }
  }
  return map
}

/**
 * The archive (Archive/, where daily-review keeps my original of each day it cleans up: the same
 * tags and links as the cleaned note) counts for neither tags nor backlinks, so nothing shows twice.
 * Its notes still open, with their tags and links working.
 */
const inArchive = (id: string) => /^archive\//i.test(id)

// ── Tags ─────────────────────────────────────────────────────────────────────────────────

export type TagCount = { tag: string; count: number }


/**
 * Every tag, A–Z, with how many notes have it, nested ones counting for their parents too (a note
 * tagged #sport/cycling counts for #sport and #sport/cycling; a parent no note names is listed).
 * Rebuilt when the index changes.
 */
let tagList: { version: number; list: TagCount[] } | null = null
export function allTags(): TagCount[] {
  refresh()
  if (tagList?.version === state.version) return tagList.list
  const shown = new Map<string, string>()
  const notes = new Map<string, Set<string>>()
  for (const e of index.values()) {
    if (inArchive(e.id)) continue
    for (const t of e.tags) {
      const parts = t.split('/')
      for (let i = 1; i <= parts.length; i++) {
        const name = parts.slice(0, i).join('/')
        const key = tagKey(name)
        if (!shown.has(key)) shown.set(key, name)
        let set = notes.get(key)
        if (!set) notes.set(key, (set = new Set()))
        set.add(e.id)
      }
    }
  }
  const list = [...shown].map(([key, tag]) => ({ tag, count: notes.get(key)!.size }))
  list.sort((a, b) => a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base', numeric: true }))
  tagList = { version: state.version, list }
  return list
}

/** The notes with this tag or one nested in it, newest first (not the archive's). */
export function notesTagged(tag: string) {
  const out: Entry[] = []
  for (const e of refresh().values()) if (!inArchive(e.id) && e.tags.some((t: string) => isUnder(t, tag))) out.push(e)
  return out.sort((a, b) => b.mtime - a.mtime)
}

/**
 * The lines of a note that link to the note `id`, as plain text, in order, each once: what "Linked
 * from" shows under a backlink (in a daily note, what that day said about it).
 */
export function linkLines(body: string, id: string, limit = 3) {
  const { content } = splitFrontmatter(body)
  // Code blanked out, line breaks kept, so the lines still match the note's.
  const lines = content.split('\n')
  const plain = content.replace(CODE, (c) => c.replace(/[^\n]/g, ' ')).split('\n')
  const out: string[] = []
  for (let i = 0; i < plain.length && out.length < limit; i++) {
    if (!plain[i].includes('[[') && !plain[i].includes('](')) continue
    if (!targetsOf(plain[i]).some((t) => resolve(t)?.id === id)) continue
    const text = plainLine(lines[i].replace(/^\s*#{1,6}\s+/, ''))
    if (text) out.push(text.length > 240 ? text.slice(0, 239).trimEnd() + '…' : text)
  }
  return out
}

// ── Embeds ───────────────────────────────────────────────────────────────────────────────

export type EmbedSource =
  | { ok: true; id: string; title: string; part?: string; md: string }
  | { ok: false; note: string; part?: string; why: 'note' | 'block' | 'heading' }

/** At most this many lines of a note are shown where it's embedded. */
const EMBED_LINES = 60

const indentOf = (l: string) => /^\s*/.exec(l)![0].replace(/\t/g, '    ').length
const dedent = (lines: string[]) => {
  const min = Math.min(...lines.filter((l) => l.trim()).map(indentOf))
  return lines.map((l) => l.slice(Math.min(min, /^\s*/.exec(l)![0].length)))
}

/**
 * What `![[target]]` shows (lib/blocks.ts): `Note#^id` the line with that block id (and the lines
 * indented under it: a list item's own items), `Note#Heading` that heading's section, `Note` the
 * whole note (its first EMBED_LINES lines). Without the frontmatter, and without block ids.
 */
export function embedSource(target: string): EmbedSource {
  const { note, heading } = parseLink(target)
  const e = note ? resolve(note) : undefined
  if (!e) return { ok: false, note, part: heading, why: 'note' }
  const lines = splitFrontmatter(bodyOf(e)).content.split('\n')
  let picked: string[]
  if (heading?.startsWith('^')) {
    const id = heading.slice(1)
    let i = lines.findIndex((l) => blockIdOf(l) === id)
    if (i < 0) i = lines.findIndex((l) => blockIdOf(l)?.toLowerCase() === id.toLowerCase())
    if (i < 0) return { ok: false, note: e.title, part: heading, why: 'block' }
    let j = i + 1
    if (/^\s*([-*+]|\d+[.)])\s/.test(lines[i])) while (j < lines.length && lines[j].trim() && indentOf(lines[j]) > indentOf(lines[i])) j++
    picked = dedent(lines.slice(i, j))
  } else if (heading) {
    const want = heading.toLowerCase()
    const level = (l: string) => /^(#{1,6})\s/.exec(l)?.[1].length ?? 0
    const i = lines.findIndex((l) => level(l) > 0 && stripBlockId(l.replace(/^#{1,6}\s+/, '').replace(/\s+#+\s*$/, '')).trim().toLowerCase() === want)
    if (i < 0) return { ok: false, note: e.title, part: heading, why: 'heading' }
    let j = i + 1
    while (j < lines.length && !(level(lines[j]) > 0 && level(lines[j]) <= level(lines[i]))) j++
    picked = lines.slice(i + 1, j)
  } else picked = lines
  while (picked.length && !picked[0].trim()) picked.shift()
  while (picked.length && !picked.at(-1)!.trim()) picked.pop()
  const cut = picked.length > EMBED_LINES
  const md = picked.slice(0, EMBED_LINES).map(stripBlockId).join('\n') + (cut ? '\n\n…' : '')
  return { ok: true, id: e.id, title: e.title, part: heading?.startsWith('^') ? undefined : heading, md }
}

export function backlinksOf(id: string) {
  const out: Entry[] = []
  for (const e of index.values()) {
    if (e.id === id || inArchive(e.id)) continue
    if (e.targets.some((t: string) => resolve(t)?.id === id)) out.push(e)
  }
  return out.sort((a, b) => b.mtime - a.mtime)
}

// ── Text ─────────────────────────────────────────────────────────────────────────────────

/** Frontmatter at the top (between --- lines): not part of a note's text for previews and search. */
export function splitFrontmatter(body: string) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(body)
  return m ? { frontmatter: m[1], content: body.slice(m[0].length) } : { frontmatter: null, content: body }
}

/** A line of markdown as plain text: links as their text, no list marks, checkbox, quote or emphasis. */
function plainLine(line: string) {
  return stripBlockId(line)
    .trim()
    .replace(WIKILINK, (_m, _e, inner: string) => {
      const { note, heading, alias } = parseLink(inner)
      return alias || note || heading || ''
    })
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    // A checkbox can be escaped (`\[x]`: daily-review's archived originals, kept off the to-do list).
    .replace(/^[-*+]\s*(\\?\[[ xX]\\?\]\s*)?|^\d+\.\s*|^>\s*/, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!>])/g, (_m, c: string) => (c === '*' || c === '_' || c === '`' ? '' : c))
    .replace(/[*_`]/g, '')
    .trim()
}

/** One line for lists: the first line with text, without markdown. */
export function excerpt(body: string) {
  const { content } = splitFrontmatter(body)
  for (const raw of stripCode(content).split('\n')) {
    const l = raw.trim()
    if (!l || l.startsWith('#') || /^(-{3,}|\*{3,})$/.test(l)) continue
    const text = plainLine(l)
    if (text) return text.slice(0, 140)
  }
  return ''
}

/**
 * The lines of a note that carry this tag (or one nested in it), as plain text, in order, each
 * once: what a tag's page shows under the note. None when the tag is only in the frontmatter.
 */
export function tagLines(body: string, tag: string, limit = 5) {
  const { content } = splitFrontmatter(body)
  const out: string[] = []
  const seen = new Set<number>()
  for (const t of inlineTags(content)) {
    if (!isUnder(t.tag, tag)) continue
    const start = content.lastIndexOf('\n', t.at - 1) + 1
    if (seen.has(start)) continue
    seen.add(start)
    const end = content.indexOf('\n', t.at)
    // A heading's #s go too ("## Plans #idea" → "Plans #idea").
    const text = plainLine(content.slice(start, end < 0 ? undefined : end).replace(/^\s*#{1,6}\s+/, ''))
    if (text) out.push(text.length > 240 ? text.slice(0, 239).trimEnd() + '…' : text)
    if (out.length === limit) break
  }
  return out
}

// ── Writing ──────────────────────────────────────────────────────────────────────────────

/** Writes all or nothing: a temp file next to the note, then a rename. */
/**
 * Refuses a path in the vault that isn't really there: the note is a link (a write would go where it
 * points, a read would show what's there), or a folder on its way is a link out of the vault. Nothing
 * Nocha makes is a link, and the vault's walk skips them; this stops one made by a job's run from
 * turning the next save into a write elsewhere (Foo.md → ~/.bashrc).
 */
export function checkInVault(file: string) {
  let root: string
  try {
    root = fs.realpathSync(NOTES_DIR)
  } catch {
    return file // no vault yet: nothing in it can be a link
  }
  const shown = path.relative(NOTES_DIR, file) || file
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
  if (real !== root && !real.startsWith(root + path.sep)) throw new Error(`“${shown}” is in a folder that links out of the notes folder`)
  return file
}

export function writeAtomic(file: string, body: string) {
  checkInVault(file)
  claimWrite(file, body)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`)
  fs.writeFileSync(tmp, body)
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
  const file = fileOf(id)
  refresh()
  if (fs.existsSync(file) || resolve(id)?.id.toLowerCase() === id.toLowerCase())
    throw new Conflict(`There’s already a note called “${id}”`)
  writeAtomic(file, body)
  refresh()
  notify('notes')
  return id
}

const CHANGED = 'This note changed elsewhere since you opened it'

/**
 * Saves an edit made from `baseHash` (the version it started from). If the file changed since and
 * `baseBody` (that version's text) is given, both sets of changes are merged (lib/merge3.ts); only
 * changes to the same lines throw a Conflict. Returns what the file now holds.
 */
export function saveNote(id: string, body: string, baseHash: string, baseBody?: string): { hash: string; body: string } {
  const file = fileOf(id)
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
  if (current === null) throw conflict('This note was deleted or renamed elsewhere', 'gone')
  // Already holds this text (the same edit saved from another tab or device): nothing to choose.
  if (current === body) return { hash: hashOf(body), body }
  if (hashOf(current) !== baseHash) {
    if (baseBody === undefined || hashOf(baseBody) !== baseHash) throw conflict(CHANGED, 'no-base')
    const r = mergeOrClash(baseBody, body, current)
    if ('clash' in r) throw conflict(CHANGED, 'clash', r.clash)
    console.info(`notes: merged an edit of ${id} with a change made elsewhere`)
    body = r.text
    if (current === body) return { hash: hashOf(body), body }
  }
  writeAtomic(file, body)
  refresh()
  notify('notes')
  return { hash: hashOf(body), body }
}

/** Appends to a note (a blank line between), creating it if needed. */
export function appendNote(id: string, text: string, ifNew: () => string = () => '') {
  const file = fileOf(id)
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ifNew()
  const sep = !current ? '' : current.endsWith('\n') ? '' : '\n'
  writeAtomic(file, current + sep + text.replace(/\n*$/, '\n'))
  refresh()
  notify('notes')
}

/**
 * Puts a line at the end of a `## heading` section (before the next heading of the same or a higher
 * level), or at the end of the note if there's no such heading (with `create`, under a new one there).
 */
export function insertUnderHeading(body: string, heading: string, line: string, { create = false } = {}) {
  const lines = body.split('\n')
  const re = new RegExp(`^##\\s+${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i')
  const at = lines.findIndex((l) => re.test(l))
  if (at < 0) {
    // With create, the heading is added at the end first (after a blank line), as bin/note does.
    if (create) {
      const text = body.replace(/\n+$/, '')
      return (text ? text + '\n\n' : '') + `## ${heading}\n${line}\n`
    }
    const sep = !body ? '' : body.endsWith('\n') ? '' : '\n'
    return body + sep + line + '\n'
  }
  let end = lines.length
  for (let i = at + 1; i < lines.length; i++)
    if (/^#{1,2}\s/.test(lines[i])) {
      end = i
      break
    }
  // After the section's last non-empty line (an empty "- " placeholder counts as empty).
  let last = at
  for (let i = at + 1; i < end; i++) if (lines[i].trim() && lines[i].trim() !== '-') last = i
  lines.splice(last + 1, 0, line)
  return lines.join('\n')
}

/**
 * Renames or moves a note, and updates [[links]] to it in other notes so they keep working
 * (as Obsidian does). Returns how many notes had links updated.
 */
export function renameNote(id: string, newId: string) {
  const from = fileOf(id)
  const to = fileOf(newId)
  refresh()
  const self = index.get(id)
  if (!self) throw new Conflict('This note was deleted or renamed elsewhere')
  if (id === newId) return 0
  if (fs.existsSync(to) && id.toLowerCase() !== newId.toLowerCase())
    throw new Conflict(`There’s already a note called “${newId}”`)

  // Which notes link here, found before the move (links resolve against the old name).
  const before = new Map(index)
  const linking = [...before.values()].filter((e) => e.targets.some((t: string) => resolve(t, before)?.id === id))
  checkInVault(from)
  checkInVault(to)
  fs.mkdirSync(path.dirname(to), { recursive: true })
  claimMove(from)
  claimMove(to)
  fs.renameSync(from, to)
  renameNoteStar(id, newId)
  markChanged()
  refresh()

  // Write the shortest form that still finds the note: its name, or its path if the name is shared.
  const newTitle = newId.slice(newId.lastIndexOf('/') + 1)
  const linkText = resolve(newTitle)?.id === newId ? newTitle : newId
  // Resolve against the index as it was, so a link to another note with the same name
  // ([[Plan]] for 'Plan' when 'Work/Plan' moves) is left alone.
  const wasHere = (target: string) => resolve(target, before)?.id === id
  let changed = 0
  for (const e of linking) {
    const eid = e.id === id ? newId : e.id
    const file = fileOf(eid)
    const body = fs.readFileSync(file, 'utf8')
    const next = retargetLinks(body, (target) => (wasHere(target) ? linkText : null))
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
export function trashNote(id: string) {
  const file = fileOf(id)
  if (!fs.existsSync(file)) return
  const trash = path.join(NOTES_DIR, '.trash')
  fs.mkdirSync(trash, { recursive: true })
  const base = id.replace(/\//g, ' ∕ ')
  let dest = path.join(trash, base + '.md')
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(trash, `${base} ${n}.md`)
  claimMove(file)
  fs.renameSync(file, dest)
  dropNoteStar(id)
  markChanged()
  refresh()
  notify('notes')
}

const folderPath = (folder: string) => path.join(NOTES_DIR, ...folder.split('/'))

/**
 * Renames or moves a folder with everything in it. Links ([[Note]] or [text](Note.md)) written with a
 * path that no longer finds the note are updated: the folder's full path ([[Old/Note]]), or the end of a path through it
 * ([[Old/Note]] for Parent/Old/Note when Parent/Old moves). Links by name alone keep working anyway.
 * Returns how many notes changed.
 */
export function renameFolder(from: string, to: string) {
  const a = checkFolder(from)
  const b = checkFolder(to)
  if (!a || !b) throw new Error('A folder needs a name')
  if (a === b) return 0
  if (b.toLowerCase().startsWith(a.toLowerCase() + '/')) throw new Error('A folder can’t go inside itself')
  const src = folderPath(a)
  const dest = folderPath(b)
  if (!fs.existsSync(src)) throw new Conflict('This folder was moved or deleted elsewhere')
  if (fs.existsSync(dest) && a.toLowerCase() !== b.toLowerCase()) throw new Conflict(`There’s already a folder called “${b}”`)
  // Where links pointed before the move.
  refresh()
  const before = new Map(index)
  checkInVault(src)
  checkInVault(dest)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  // Each note in it, where it was and where it goes: the move is mine.
  for (const e of before.values())
    if (e.folder.toLowerCase() === a.toLowerCase() || e.folder.toLowerCase().startsWith(a.toLowerCase() + '/')) {
      claimMove(fileOf(e.id))
      claimMove(fileOf(b + e.id.slice(a.length)))
    }
  fs.renameSync(src, dest)
  renameFolderStars(a, b)
  markChanged()
  refresh()
  const prefix = a.toLowerCase() + '/'
  /** What a link's target becomes, or null to leave it. */
  const retarget = (note: string) => {
    const t = note.trim()
    if (!t.includes('/')) return null // by name: still finds it
    const lower = t.toLowerCase()
    // Written with the folder's full path (also to a note not written yet).
    if (lower.startsWith(prefix)) return `${b}/${t.slice(prefix.length)}`
    // The end of a path through the folder: only if it no longer finds the note.
    const hit = resolve(t, before)
    if (!hit || !hit.id.toLowerCase().startsWith(prefix)) return null
    const now = b + hit.id.slice(a.length)
    const n = now.toLowerCase()
    return n === lower || n.endsWith('/' + lower) ? null : now
  }
  let changed = 0
  for (const e of index.values()) {
    const file = fileOf(e.id)
    const body = bodyOf(e)
    const next = retargetLinks(body, retarget)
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
  const trash = path.join(NOTES_DIR, '.trash')
  fs.mkdirSync(trash, { recursive: true })
  const base = f.replace(/\//g, ' ∕ ')
  let dest = path.join(trash, base)
  for (let n = 2; fs.existsSync(dest); n++) dest = path.join(trash, `${base} ${n}`)
  for (const e of refresh().values())
    if (e.folder.toLowerCase() === f.toLowerCase() || e.folder.toLowerCase().startsWith(f.toLowerCase() + '/')) claimMove(fileOf(e.id))
  fs.renameSync(src, dest)
  dropFolderStars(f)
  markChanged()
  refresh()
  notify('notes')
}

/** A note's text straight from its file, or null if it isn't there. */
export function readNoteFile(id: string) {
  const file = checkInVault(fileOf(id))
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
}
// ── Channel folders ────────────────────────────────────────────────────────────────────────────
// A folder shown as a channel (its notes are posts, any number a day) is tagged with a hidden file in it,
// `.channel`, and Nocha shows it as a channel: each note directly in it is a post there
// (server/feeds.server.ts). The tag holds the channel's id (`channel: cycling-night`), so the channel
// moves with its folder. A folder inside a tagged one is part of that channel (its Threads/), never
// a channel itself: only the outermost tag counts. The daily notes' folder (Daily/) is #daily, tagged or not.

export const CHANNEL_MARK = '.channel'
const ALWAYS_CHANNELS: Record<string, string> = { [vaultFolders().daily]: 'daily' }

function readChannelMarks(marked: string[], dirs: string[]) {
  const out = new Map<string, string>()
  const all = [...marked.filter(Boolean)]
  for (const f of Object.keys(ALWAYS_CHANNELS)) if (dirs.includes(f) && !all.includes(f)) all.push(f)
  for (const folder of all.sort((a, b) => a.length - b.length)) {
    if ([...out.keys()].some((o) => folder.startsWith(o + '/'))) continue
    let id = ALWAYS_CHANNELS[folder] ?? ''
    try {
      const m = /^\s*channel\s*:\s*(\S+)\s*$/m.exec(fs.readFileSync(path.join(folderPath(folder), CHANNEL_MARK), 'utf8'))
      if (m) id = m[1]
    } catch {}
    out.set(folder, id)
  }
  return out
}

/** The folders that are channels, each with the channel id in its tag ('' if it names none). As of the last refresh. */
export const channelMarks = () => g.__channelMarks ?? new Map<string, string>()

/** Whether a folder ('Jobs/Football', 'Daily') is a channel. */
export const isChannelFolder = (folder: string) => channelMarks().has(folder)

/** The channel a folder belongs to, itself or a folder it's inside ('Jobs/Football' for 'Jobs/Football/Threads'), or null. */
export const channelAround = (folder: string) => {
  for (const f of channelMarks().keys()) if (folder === f || folder.startsWith(f + '/')) return f
  return null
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

/** Every folder in the notes folder, empty ones too (as of the last refresh). */
export const folders = () => g.__noteFolders ?? []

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

// ── Search ───────────────────────────────────────────────────────────────────────────────

// fold (notes-search.server.ts): lower case without accents, so "cafe" finds "Café".

export type NoteHit = { id: string; title: string; folder: string; snippet: string; mtime: number }

/** Search's filters that apply to notes (lib/search-query.ts): a folder (and those in it), changed between, holding a link or an image. */
export type NoteFilter = { in?: string; after?: number; before?: number; link?: boolean; image?: boolean }

const IMAGE_IN_NOTE = /!\[[^\]]*\]\([^)]+\)|!\[\[[^\]]+\.(png|jpe?g|gif|webp|avif|svg|heic)(\|[^\]]*)?\]\]/i

function passes(e: Entry, f: NoteFilter) {
  if (f.in !== undefined) {
    const want = fold(f.in.replace(/^\/+|\/+$/g, ''))
    const folder = fold(e.folder)
    if (folder !== want && !folder.startsWith(want + '/')) return false
  }
  if (f.after !== undefined && e.mtime < f.after) return false
  if (f.before !== undefined && e.mtime >= f.before) return false
  if (f.link && !e.link) return false
  if (f.image && !e.image) return false
  return true
}

/**
 * Notes holding every word of the query (anywhere in the title, folder or text; a word also
 * matches the start of longer words). Title matches first, then by how often the words appear.
 * The snippet is escaped HTML with <mark> around matches.
 */
export function searchNotes(q: string, limit = 50, only?: NoteFilter): NoteHit[] {
  const words = fold(q).match(/[\p{L}\p{N}]+/gu) ?? []
  if (!words.length && !only) return []
  const notes = refresh()
  // The words are looked up in the search cache (notes-search.server.ts); filters alone, every note.
  const found = words.length
    ? matchNotes(words).flatMap(({ id, score }) => {
        const e = notes.get(id)
        return e ? [{ e, score }] : []
      })
    : [...notes.values()].map((e) => ({ e, score: 0 }))
  return found
    // Posts in a channel (a tagged folder: Jobs/Football/, Daily/) are found as messages (searchMessages); not twice.
    .filter(({ e }) => !isChannelFolder(e.folder) && (!only || passes(e, only)))
    .sort((a, b) => b.score - a.score || b.e.mtime - a.e.mtime)
    .slice(0, limit)
    // Only the notes shown are read, for their snippet.
    .map(({ e }) => ({ id: e.id, title: e.title, folder: e.folder, mtime: e.mtime, snippet: snippetOf(bodyOf(e), words, e.title) }))
}

function snippetOf(body: string, words: string[], title: string) {
  const { content } = splitFrontmatter(body)
  // A first '# heading' that repeats the title adds nothing.
  const text = content.replace(/^\s*#\s+(.*)\n?/, (line, h: string) => (fold(h.trim()) === fold(title) ? '' : line))
  const plain = text
    .replace(WIKILINK, (_m, _e, inner: string) => {
      const { note, heading, alias } = parseLink(inner)
      return alias || note || heading || ''
    })
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  // Fold char by char, one char each, so positions in the folded text match the original.
  const chars = [...plain]
  // (emoji and other two-unit chars become one placeholder unit).
  const flat = chars.map((c) => (fold(c).length === 1 ? fold(c) : c.length === 1 ? c : '\uFFFD')).join('')
  // No words (filters alone): the note's opening, nothing marked.
  if (!words.length) return escapeHtml(chars.slice(0, 180).join('')) + (chars.length > 180 ? '…' : '')
  const at = Math.min(...words.map((w) => flat.indexOf(w)).filter((i) => i >= 0), chars.length)
  const from = Math.max(0, at - 50)
  const to = Math.min(chars.length, from + 180)
  const re = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
  let html = ''
  let last = from
  for (const m of flat.slice(from, to).matchAll(re)) {
    const a = from + m.index!
    html += escapeHtml(chars.slice(last, a).join('')) + '<mark>' + escapeHtml(chars.slice(a, a + m[0].length).join('')) + '</mark>'
    last = a + m[0].length
  }
  html += escapeHtml(chars.slice(last, to).join(''))
  return (from > 0 ? '…' : '') + html + (to < chars.length ? '…' : '')
}

export type { Entry as NoteEntry }
