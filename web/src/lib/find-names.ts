// Finding things by name on the Search page: folders, and, when a search finds nothing, the names closest to
// what was typed. In the page, from the lists it already has: nothing is asked of the server.
import { noteSlug } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'
import { hasFilters, parseSearch } from '#/lib/search-query'
import { fold, foldQuery, score, scoreFolded } from '#/lib/switcher'

const wordsOf = (s: string) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? []

/** The words of a search, or none if it has filters: those are about notes and posts. */
const typed = (q: string) => {
  const query = parseSearch(q)
  return hasFilters(query) ? [] : wordsOf(query.words)
}

const nameOf = (folder: string) => folder.slice(folder.lastIndexOf('/') + 1)

/**
 * The folders worth listing: not the channels (found as channels, by the same name) nor the Threads folder in each.
 */
export function plainFolders(folders: string[], channels: { folder: string }[]) {
  const tagged = new Set(channels.map((c) => c.folder))
  return folders.filter((f) => !tagged.has(f) && !(nameOf(f) === 'Threads' && tagged.has(f.slice(0, f.lastIndexOf('/')))))
}

/** The folders with every word in their path, one at least in their own name, best first. */
export function folderHits(folders: string[], q: string, limit = 5): string[] {
  const words = typed(q)
  if (!words.length) return []
  const query = words.join(' ')
  return folders
    .filter((f) => words.every((w) => fold(f).includes(w)) && words.some((w) => fold(nameOf(f)).includes(w)))
    .sort((a, b) => (score(query, nameOf(b)) ?? 0) - (score(query, nameOf(a)) ?? 0) || a.length - b.length || a.localeCompare(b))
    .slice(0, limit)
}

/** Whether a name has every word typed, for a list that's on the page already; anything does with none typed. */
export function nameHas(q: string): (name: string) => boolean {
  const words = wordsOf(q)
  return (name) => words.every((w) => fold(name).includes(w))
}

/** The alias a note is found by: the best with every word typed, when its own name doesn't have them. */
export function aliasFound(n: NoteRef, q: string): string | undefined {
  if (!n.aliases || nameHas(q)(n.title)) return undefined
  return n.aliases.filter(nameHas(q)).sort((a, b) => (score(q, b) ?? 0) - (score(q, a) ?? 0))[0]
}

/** A folder's page, its box: the folders and notes anywhere under `path` with every word typed in their name (or one of a note's aliases), best first. */
export function namesUnder(path: string, q: string, all: { notes: NoteRef[]; folders: string[] }): { folders: string[]; notes: NoteRef[] } {
  const words = wordsOf(q)
  if (!words.length) return { folders: [], notes: [] }
  const query = foldQuery(words.join(' '))
  const under = path ? `${path}/` : ''
  const best = <T,>(list: T[], name: (x: T) => string, others: (x: T) => string[] | undefined = () => undefined) =>
    list
      // Each name's score worked out once, not at every comparison of the sort.
      .flatMap((x) => {
        const own = fold(name(x))
        const also = others(x)
        const fits = (also ? [own, ...also.map(fold)] : [own]).filter((t) => words.every((w) => t.includes(w)))
        return fits.length ? [{ x, name: name(x), s: Math.max(...fits.map((t) => scoreFolded(query, t) ?? 0)) }] : []
      })
      .sort((a, b) => b.s - a.s || a.name.localeCompare(b.name))
      .map((f) => f.x)
  return {
    folders: best(all.folders.filter((f) => f.startsWith(under)), nameOf),
    notes: best(all.notes.filter((n) => n.id.startsWith(under)), (n) => n.title, (n) => n.aliases),
  }
}

/** How many letters may be wrong in a word this long. */
const slack = (w: string) => (/\d/.test(w) || w.length < 4 ? 0 : w.length < 8 ? 1 : 2)

/**
 * How many letters to change, add, drop or swap with the next to get from `a` to `b`, or to the start of `b` (a word
 * half typed); more than `max` is Infinity.
 */
export function lettersOff(a: string, b: string, max: number): number {
  if (b.length < a.length - max) return Infinity
  const to = b.slice(0, a.length + max)
  let before: number[] = []
  let last = Array.from({ length: to.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= to.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === to[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === to[j - 2] && a[i - 2] === to[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    if (Math.min(...row) > max) return Infinity
    before = last
    last = row
  }
  const off = Math.min(...last)
  return off > max ? Infinity : off
}

/** How far a name is from the words: 0 is all there. A word that isn't in it at all counts MISSING; Infinity is no match. */
const MISSING = 3
function distance(words: string[], name: string) {
  const has = wordsOf(name)
  let off = 0
  let missing = 0
  for (const w of words) {
    const best = has.some((h) => h.includes(w)) ? 0 : Math.min(Infinity, ...has.map((h) => lettersOff(w, h, slack(w))))
    if (best === Infinity) missing++
    else off += best
  }
  // One word may be remembered wrong, if there are others to go by.
  return missing > (words.length > 1 ? 1 : 0) ? Infinity : off + missing * MISSING
}

export type CloseName = { kind: 'note' | 'folder' | 'channel'; key: string; name: string; note?: NoteRef; folder?: string; channel?: string }

/** "Did you mean": the names of notes, folders and channels closest to a search that found nothing. */
export function closeNames(q: string, all: { notes: NoteRef[]; folders: string[]; channels: { name: string; dm?: { label: string } | null }[] }, limit = 5): CloseName[] {
  const words = typed(q)
  if (!words.length) return []
  const found: { d: number; c: CloseName }[] = []
  const look = (c: CloseName) => {
    const d = Math.min(distance(words, c.name), ...(c.note?.aliases ?? []).map((a) => distance(words, a)))
    if (d < Infinity) found.push({ d, c })
  }
  for (const c of all.channels) look({ kind: 'channel', key: `c:${c.name}`, name: c.dm?.label ?? c.name, channel: c.name })
  for (const f of all.folders) look({ kind: 'folder', key: `f:${noteSlug(f)}`, name: nameOf(f), folder: f })
  for (const n of all.notes) look({ kind: 'note', key: `n:${n.id}`, name: n.title, note: n })
  return found
    .sort((a, b) => a.d - b.d || a.c.name.length - b.c.name.length || a.c.name.localeCompare(b.c.name))
    .slice(0, limit)
    .map((f) => f.c)
}
