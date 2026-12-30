// Putting a template in a note, as Obsidian does: its text where the cursor is, and its properties among the note's own.
import { splitFrontmatter } from '#/lib/tags'

export type Change = { from: number; to: number; insert: string }

/** A frontmatter's properties, each with its lines as written. */
function blocks(frontmatter: string) {
  const out: { key: string; lines: string[] }[] = []
  for (const line of frontmatter.split('\n')) {
    const key = /^([^\s#:-][^:]*):(?:\s|$)/.exec(line)?.[1].trim().toLowerCase()
    if (key) out.push({ key, lines: [line] })
    else if (line.trim()) out.at(-1)?.lines.push(line)
  }
  return out
}
const empty = (lines: string[]) => lines.length === 1 && /:\s*(?:\[\s*\]|""|'')?\s*$/.test(lines[0])

const LISTS = /^(?:tags?|alias(?:es)?|cssclass(?:es)?)$/
/** A list's items, as written. */
function items(lines: string[]) {
  const value = lines[0].slice(lines[0].indexOf(':') + 1).trim()
  if (!value) return lines.slice(1).map((l) => l.trim().replace(/^-\s+/, '')).filter(Boolean)
  return [...(/^\[(.*)\]$/.exec(value)?.[1] ?? value).matchAll(/\s*("(?:[^"\\]|\\.)*"|'[^']*'|[^,]*)\s*(?:,|$)/g)].map((m) => m[1].trim()).filter(Boolean)
}

/** The note's properties with the template's: those it lacks or left empty, and the tags and aliases it doesn't have. What it has stays. */
export function mergeProperties(note: string, template: string) {
  const mine = blocks(note)
  let changed = false
  for (const theirs of blocks(template)) {
    const own = mine.find((b) => b.key === theirs.key)
    if (!own) mine.push(theirs)
    else if (empty(own.lines) && !empty(theirs.lines)) own.lines = theirs.lines
    else if (LISTS.test(own.key)) {
      const have = items(own.lines)
      const more = items(theirs.lines).filter((t) => !have.some((h) => h.toLowerCase() === t.toLowerCase()))
      if (!more.length) continue
      own.lines = [own.lines[0].slice(0, own.lines[0].indexOf(':') + 1), ...[...have, ...more].map((t) => `  - ${t}`)]
    } else continue
    changed = true
  }
  return changed ? mine.flatMap((b) => b.lines).join('\n') : note
}

/** What changes in the note, and where the cursor goes: after the template's text. */
export function insertTemplate(note: string, at: number, template: string): { changes: Change[]; cursor: number } {
  const t = splitFrontmatter(template)
  const mine = splitFrontmatter(note).frontmatter
  const changes: Change[] = []
  let moved = 0
  if (t.frontmatter?.trim()) {
    if (mine === null) changes.push({ from: 0, to: 0, insert: `---\n${t.frontmatter}\n---\n` })
    else {
      const from = note.indexOf('\n') + 1
      const insert = mergeProperties(mine, t.frontmatter)
      if (insert !== mine) changes.push({ from, to: from + mine.length, insert })
    }
    moved = changes.reduce((n, c) => n + c.insert.length - (c.to - c.from), 0)
  }
  // Its last line break only where words follow.
  const text = /^[ \t]*(?:\n|$)/.test(note.slice(at)) ? t.content.replace(/\n+$/, '') : t.content
  changes.push({ from: at, to: at, insert: text })
  return { changes, cursor: at + moved + text.length }
}
