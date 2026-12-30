// Notes that say a note's name without linking to it (lib/unlinked.ts), and linking them. Server only.
import { linkWriter } from '#/lib/note-links'
import { linkedLine, namesPattern, namesToFind, unlinkedIn } from '#/lib/unlinked'
import { fold, notesSaying } from './notes-search.server'
import { plainLine } from './notes-text.server'
import { Conflict, bodyOf, hashOf, readNoteFile, refresh, saveNote } from './notes.server'
import { isTemplate, templatesPlace } from './templates-folder.server'

const MAX_NOTES = 50
const MAX_LINES = 5
/** Notes read at most: a name that's a common word is in thousands. */
const MAX_READ = 500
const SHOWN = 240

/** A line that says it: its words around the name, and as it's in the file, to find it again. `can`: whether it can be linked there. */
export type UnlinkedLine = { line: number; raw: string; before: string; name: string; after: string; can: boolean }
export type Unlinked = { notes: { id: string; title: string; folder: string; lines: UnlinkedLine[] }[]; more: boolean }

function lookFor(id: string) {
  const all = refresh()
  const note = all.get(id)
  const names = note ? namesToFind(note.title, note.aliases) : []
  return note && names.length ? { all, note, names, pattern: namesPattern(names), target: linkWriter([...all.values()])(note) } : null
}

function shown(raw: string, pattern: RegExp) {
  const text = plainLine(raw.replace(/^\s*#{1,6}\s+/, ''))
  const m = [...text.matchAll(pattern)].at(0)
  if (!m) return { before: text.slice(0, SHOWN), name: '', after: '' }
  const from = text.length > SHOWN ? Math.max(0, m.index - 80) : 0
  const end = m.index + m[0].length
  const to = Math.max(end, from + SHOWN)
  return { before: (from ? '…' : '') + text.slice(from, m.index), name: m[0], after: text.slice(end, to) + (to < text.length ? '…' : '') }
}

/** Newest first; not the archive's (notes-find.server.ts) nor templates. */
export function unlinkedMentions(id: string): Unlinked {
  const look = lookFor(id)
  if (!look) return { notes: [], more: false }
  const { all, names, pattern, target } = look
  const place = templatesPlace()
  const maybe = notesSaying(names.map(fold))
    .filter((n) => n !== id && !/^archive\//i.test(n) && !isTemplate(n, place))
    .flatMap((n) => all.get(n) ?? [])
    .sort((a, b) => b.mtime - a.mtime)
  const notes: Unlinked['notes'] = []
  let read = 0
  for (const e of maybe) {
    if (notes.length >= MAX_NOTES || read >= MAX_READ) return { notes, more: true }
    read++
    const found = unlinkedIn(bodyOf(e), pattern)
    if (found.length)
      notes.push({ id: e.id, title: e.title, folder: e.folder, lines: found.slice(0, MAX_LINES).map((f) => ({ line: f.line, raw: f.raw, ...shown(f.raw, pattern), can: linkedLine(f, target) !== null })) })
  }
  return { notes, more: false }
}

/** A line of a note written another way, if it's still there: where it was, or the only one like it. False if not. */
function changeLine(id: string, line: number, was: string, to: (raw: string, line: number, body: string) => string | null): { line: number; now: string } | null {
  for (let attempt = 0; attempt < 3; attempt++) {
    const body = readNoteFile(id)
    if (body === null) return null
    const lines = body.split('\n')
    const at = lines[line] === was ? line : lines.indexOf(was)
    if (at < 0 || (at !== line && lines.lastIndexOf(was) !== at)) return null
    const now = to(was, at, body)
    if (now === null) return null
    lines[at] = now
    try {
      saveNote(id, lines.join('\n'), hashOf(body))
      return { line: at, now }
    } catch (e) {
      // Changed between the read and the write (an autosave): read again.
      if (!(e instanceof Conflict)) throw e
    }
  }
  return null
}

const CHANGED = 'That line changed meanwhile'

/** Links the names in a line of note `from` to note `id`. What the line is now, for unlinkMention. */
export function linkMention(id: string, from: string, line: number, raw: string) {
  const look = lookFor(id)
  if (!look) throw new Error('That note is gone')
  const done = changeLine(from, line, raw, (_raw, at, body) => {
    const found = unlinkedIn(body, look.pattern).find((f) => f.line === at)
    return found ? linkedLine(found, look.target) : null
  })
  if (!done) throw new Error(CHANGED)
  return done
}

/** Undo: the line as it was. */
export function unlinkMention(from: string, line: number, now: string, was: string) {
  if (!changeLine(from, line, now, () => was)) throw new Error(CHANGED)
}
