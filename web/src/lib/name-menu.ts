// The names offered while a link is typed in a reply (components/Composer.tsx), as in a note's editor: `~cha` channels,
// `/fol` folders, `[[no` notes.
import { escapeRe } from '#/lib/escape-re'
import { aliasFound, namesUnder } from '#/lib/find-names'
import { linkWriter, linkable } from '#/lib/note-links'
import type { NoteRef } from '#/lib/note-links'
import { written } from '#/lib/place-links'

export type NameRow = { label: string; what: string; /** What takes the place of what's typed. */ write: string }
/** `name` as in hooks/use-places.ts: a folder's with its /. */
export type PlaceName = { project?: string; name: string; channel: boolean }

const MOST = 20

/** While one is typed right before the cursor: what it could be, and where it starts. Null otherwise. */
export function nameMenu(text: string, cursor: number, places: PlaceName[], tree: { notes: NoteRef[] }): { from: number; rows: NameRow[] } | null {
  const before = text.slice(0, cursor)
  const note = /\[\[([^\]\n|#]+)$/.exec(before)
  if (note) {
    const { notes } = namesUnder('', note[1], { notes: tree.notes, folders: [] })
    const inside = linkWriter(tree.notes)
    const rows = notes.slice(0, MOST).map((n) => {
      const alias = aliasFound(n, note[1])
      return {
        label: `:${alias ?? n.title}`,
        what: alias ? `Alias of ${n.title}` : n.folder || 'Note',
        write: `[[${inside(n, alias && linkable(alias) ? alias : undefined)}]]`,
      }
    })
    return rows.length ? { from: note.index, rows } : null
  }
  const project = projectMenu(before, places)
  if (project) return project
  const place = /(?:^|[\s(])([~/])([\p{L}\p{N}_][^\s~()[\]]*)$/u.exec(before)
  if (!place) return null
  const [, sign, name] = place
  const typed = name.toLowerCase()
  // Ones with a part of the name starting so: Enter after "/etc" stays a new line. None once it's whole.
  const rank = (p: PlaceName) => {
    const own = p.name.replace(/^\//, '').toLowerCase()
    return own.startsWith(typed) ? 0 : new RegExp(`[/-]${escapeRe(typed)}`, 'u').test(own) ? 1 : 2
  }
  const rows = places
    .filter((p) => !p.project && p.channel === (sign === '~') && p.name.replace(/^\//, '').toLowerCase() !== typed && rank(p) < 2)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MOST)
    .map((p) => ({ label: written(p.name), what: p.channel ? 'Channel' : 'Folder', write: written(p.name) }))
  return rows.length ? { from: cursor - name.length - 1, rows } : null
}

/** Shared by the note editor and the message composer. Match the current title too after a rename. */
export function projectMenu(before: string, places: PlaceName[]) {
  const match = /(?:^|[\s(])(\/:([\p{L}\p{N}-]*))$/u.exec(before)
  if (!match) return null
  const typed = match[2].toLowerCase()
  const rows = places.filter((p) => p.project && p.name !== '/:' + typed &&
    (p.name.slice(2).includes(typed) || p.project.toLowerCase().includes(typed)))
    .slice(0, MOST).map((p) => ({ label: p.name, what: 'Project · ' + p.project, write: p.name }))
  return rows.length ? { from: before.length - match[1].length, rows } : null
}
