// [[Link]] handling for the pages, with the same rule as the server (notes.server.ts `resolve`):
// by name, ignoring case, anywhere in the folder; the shortest path wins if several notes share
// a name; a target with a folder ('Daily/2026-12-13') matches the end of the path.
import { dayOfDaily } from '#/lib/daily-name'
import { mayBeFile } from '#/lib/note-files'

/** `aliases`: its other names, from its frontmatter (lib/properties.ts aliasesOf); left out when it has none. */
export type NoteRef = { id: string; title: string; folder: string; aliases?: string[] }

/**
 * What goes in the brackets for each note: its name, or its path if several share the name. For one of its aliases, that
 * is what's shown, `Catherine|Kate`, as Obsidian writes it: a link by the alias alone finds nothing there.
 */
export function linkWriter(notes: readonly NoteRef[]) {
  const count = new Map<string, number>()
  for (const n of notes) count.set(n.title.toLowerCase(), (count.get(n.title.toLowerCase()) ?? 0) + 1)
  return (n: NoteRef, alias?: string) => ((count.get(n.title.toLowerCase()) ?? 0) > 1 ? n.id : n.title) + (alias ? `|${alias}` : '')
}

/** An alias that can be a link's words: these would end or split it. */
export const linkable = (alias: string) => !/[[\]|]/.test(alias)

/** In a table the | before a link's name is written \\|: the \\ isn't the target's. */
const beforeBar = (target: string) => target.replace(/\\$/, '')

/** A target written from the note it's in, as Obsidian's "Relative path to file" does: ../Trips/Tour. */
export const isRelative = (target: string) => /^\.{1,2}\//.test(target)

/** A relative target from the top of the notes, for a note in `folder` ('' if it leaves them); any other as it is. */
export function fullTarget(target: string, folder: string) {
  if (!isRelative(target)) return target
  const segs = folder ? folder.split('/') : []
  for (const s of target.split('/')) {
    if (s === '..') {
      if (!segs.length) return ''
      segs.pop()
    } else if (s && s !== '.') segs.push(s)
  }
  return segs.join('/')
}

/** A target without the ../ or / it starts with: enough to find it by the end of its path. */
export const withoutDots = (target: string) => target.replace(/^(?:\.{0,2}\/)+/, '')

/** Splits 'Note#Heading|shown' into its parts. */
export function parseLink(inner: string) {
  const bar = inner.indexOf('|')
  const target = bar < 0 ? inner : beforeBar(inner.slice(0, bar))
  const hash = target.indexOf('#')
  return {
    note: (hash < 0 ? target : target.slice(0, hash)).trim(),
    heading: hash < 0 ? undefined : target.slice(hash + 1).trim(),
  }
}

/**
 * What a [[link]] reads as: its name when it has one ([[Person/Ana|Ana]] → 'Ana'), otherwise the
 * note's own name without its folders ([[Person/Ana López]] → 'Ana López'), and a heading after ›
 * ([[Trips/Tour#Stages]] → 'Tour › Stages'). A block id (#^k3f9a) isn't words, so it isn't shown.
 */
export function linkLabel(inner: string) {
  const bar = inner.indexOf('|')
  const name = bar < 0 ? '' : inner.slice(bar + 1).trim()
  if (name) return name
  const { note, heading } = parseLink(inner)
  const base = note.replace(/\.md$/i, '').replace(/\/+$/, '')
  const shown = [base.slice(base.lastIndexOf('/') + 1), heading && !heading.startsWith('^') ? heading.split('#').map((h) => h.trim()).filter(Boolean).join(' › ') : '']
    .filter(Boolean)
    .join(' › ')
  return shown || inner.trim()
}

/**
 * Whether a [[link]] is drawn without a note's : before it (styles.css): its name has a sign already ([[Jobs/Football/2026-12-29|~football]]),
 * or it's a heading of the same note, or a file.
 */
export const unmarked = (inner: string) => {
  const { note } = parseLink(inner)
  return !note || /^[~/#@:]/.test(linkLabel(inner)) || mayBeFile(note)
}

/** Text with its [[links]] as they read (`linkLabel`), for places that show plain text: titles, pushes. */
export const plainLinks = (text: string) => text.replace(/!?\[\[([^\]\n]+?)\]\]/g, (_, inner: string) => linkLabel(inner))

export function resolveNote(target: string, notes: NoteRef[]): NoteRef | undefined {
  const t = withoutDots(target.replace(/\.md$/i, '')).toLowerCase()
  if (!t) return undefined
  let best: NoteRef | undefined
  for (const n of notes) {
    const id = n.id.toLowerCase()
    if ((id === t || id.endsWith('/' + t)) && (!best || n.id.length < best.id.length)) best = n
  }
  return best
}

/**
 * A note's URL path: lower case, spaces as dashes ('Inbox/Shopping list' → 'inbox/shopping-list').
 * The server finds the note back by comparing these (functions/notes.ts getNote).
 */
export const noteSlug = (id: string) =>
  id
    .split('/')
    .map((s) => s.toLowerCase().trim().replace(/\s+/g, '-'))
    .join('/')

/** A note's page: /notes/<its slug>, each part URL-encoded. */
export const noteHref = (id: string) => '/notes/' + noteSlug(id).split('/').map(encodeURIComponent).join('/')

/** Whether a note, by its id or its address (`noteSlug`), is a day's in the daily notes' folder: 'Daily/2026-12-13', not 'Jobs/Football/2026-12-13'. */
export const isDailyNote = (idOrSlug: string, dailyFolder: string) => dayOfDaily(idOrSlug, dailyFolder) !== null
