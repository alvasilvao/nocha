// A page of a person, place, organization or topic (People/, Places/, Organizations/, Topics/: templates/daily-review/pages.py) keeps
// its old name as an alias when I rename it: my notes still say "Katherine" after I rename the page to
// Catherine, and the daily review matches names by aliases. Server only.
import fs from 'node:fs'
import { fileOf, refresh, writeAtomic } from './notes.server'
import { asAuthor } from './note-changes.server'

const PAGE_FOLDERS = ['People', 'Places', 'Organizations', 'Topics']

const folderOf = (id: string) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '')
const nameOf = (id: string) => id.slice(id.lastIndexOf('/') + 1)

/** A name as a YAML list item: quoted if YAML could read it as something else. */
const yamlItem = (s: string) => (/^[\p{L}_][\p{L}\p{N}_ .'’-]*$/u.test(s) && !/^(true|false|null|yes|no|~)$/i.test(s) ? s : JSON.stringify(s))
const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2')

/**
 * The note's text with `name` among its frontmatter's `aliases` (added, as Obsidian writes them: a
 * list, inline or one per line, as the note has it). Unchanged if it's already there.
 */
export function addAlias(body: string, name: string): string {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(body)
  if (!fm) return `---\naliases: [${yamlItem(name)}]\n---\n${body}`
  const lines = fm[1].split(/\r?\n/)
  const at = lines.findIndex((l) => /^aliases:/.test(l))
  const has = (list: string[]) => list.some((a) => unquote(a).toLowerCase() === name.toLowerCase())
  if (at < 0) lines.push(`aliases: [${yamlItem(name)}]`)
  else {
    // Less a comment after it.
    const written = lines[at].slice('aliases:'.length)
    const value = (/["']/.test(written) ? written : written.replace(/(^|\s)#.*$/, '')).trim()
    if (value.startsWith('[') && value.endsWith(']')) {
      const items = value.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean)
      if (has(items)) return body
      lines[at] = `aliases: [${[...items, yamlItem(name)].join(', ')}]`
    } else if (/^[[{|>&*!]/.test(value)) {
      // A list over several lines, or something else this doesn't read: left as it is.
      return body
    } else if (value) {
      // aliases: Kate (one name)
      if (has([value])) return body
      lines[at] = `aliases: [${yamlItem(unquote(value))}, ${yamlItem(name)}]`
    } else {
      // aliases:\n  - Kate
      let end = at + 1
      while (end < lines.length && /^\s*-\s/.test(lines[end])) end++
      if (has(lines.slice(at + 1, end).map((l) => l.replace(/^\s*-\s/, '')))) return body
      const indent = /^(\s*)-\s/.exec(lines[at + 1] ?? '')?.[1] ?? '  '
      lines.splice(end, 0, `${indent}- ${yamlItem(name)}`)
    }
  }
  return `---\n${lines.join('\n')}\n---\n` + body.slice(fm[0].length)
}

/**
 * After renaming `oldId` to `newId`: a page in People/, Places/, Organizations/ or Topics/ that got another name
 * (not just another case) keeps the old one as an alias. Never throws: the rename is done either way.
 */
export function keepOldNameAsAlias(oldId: string, newId: string) {
  try {
    const oldName = nameOf(oldId)
    if (!PAGE_FOLDERS.includes(folderOf(oldId)) || oldName.toLowerCase() === nameOf(newId).toLowerCase()) return
    const file = fileOf(newId)
    const body = fs.readFileSync(file, 'utf8')
    const next = addAlias(body, oldName)
    if (next === body) return
    // Upkeep: Nocha's own change, not mine.
    asAuthor('nocha', 'nocha', () => writeAtomic(file, next))
    refresh()
  } catch (e) {
    console.error('page alias:', e)
  }
}
