// Looking things up in the notes: search, tags, links to a note, and the part of one a quote shows. Server only.
import { blockIdOf, stripBlockId } from '#/lib/blocks'
import { escapeHtml } from '#/lib/html'
import { isUnder, tagKey } from '#/lib/tags'
import { bodyOf, index, isChannelFolder, linkingTo, refresh, resolve, state } from '#/server/notes-index.server'
import type { Entry } from '#/server/notes-index.server'
import { fold, matchNotes } from '#/server/notes-search.server'
import { openedOrder } from '#/server/opened-notes.server'
import { CODE, dedent, indentOf, parseLink, plainLine, splitFrontmatter, targetsOf, WIKILINK } from '#/server/notes-text.server'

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
  for (const e of linkingTo(id)) {
    if (e.id === id || inArchive(e.id)) continue
    if (e.targets.some((t: string) => resolve(t)?.id === id)) out.push(e)
  }
  return out.sort((a, b) => b.mtime - a.mtime)
}

// ── Search ───────────────────────────────────────────────────────────────────────────────

// fold (notes-search.server.ts): lower case without accents, so "cafe" finds "Café".

export type NoteHit = { id: string; title: string; folder: string; snippet: string; mtime: number }

/** Search's filters that apply to notes (lib/search-query.ts): a folder (and those in it), changed between, holding a link or an image. */
export type NoteFilter = { in?: string; after?: number; before?: number; link?: boolean; image?: boolean }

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

/** How a note's name fits the words typed: it's them (5), starts with them (4), has a word starting with each (3), has them all, inside words too (2), has some (1), or none (0). */
function nameFit(title: string, words: string[]) {
  const name = (fold(title).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')
  const typed = words.join(' ')
  if (name === typed) return 5
  if (name.startsWith(typed)) return 4
  if (words.every((w) => ` ${name}`.includes(` ${w}`))) return 3
  const has = words.filter((w) => name.includes(w)).length
  return has === words.length ? 2 : has > 0 ? 1 : 0
}

/**
 * Notes holding every word of the query (anywhere in the title, folder or text; a word also
 * matches the start of longer words). By how well its name fits first (nameFit): among names that fit as
 * well, those I opened last, then by how often the words appear.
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
        // A score under a word's in the title (matchNotes): no word is in it.
        return e ? [{ e, score, fit: score < 100 ? 0 : nameFit(e.title, words) }] : []
      })
    : [...notes.values()].map((e) => ({ e, score: 0, fit: 0 }))
  const opened = words.length ? openedOrder() : new Map<string, number>()
  const place = (e: Entry) => opened.get(e.id) ?? Infinity
  const byOpened = (a: Entry, b: Entry) => (place(a) === place(b) ? 0 : place(a) - place(b))
  return found
    // Posts in a channel (a tagged folder: Jobs/Football/, Daily/) are found as messages (searchMessages); not twice.
    .filter(({ e }) => !isChannelFolder(e.folder) && (!only || passes(e, only)))
    .sort((a, b) => b.fit - a.fit || (a.fit > 0 ? byOpened(a.e, b.e) : 0) || b.score - a.score || byOpened(a.e, b.e) || b.e.mtime - a.e.mtime)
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
