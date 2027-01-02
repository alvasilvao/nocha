// A note’s markdown as text: its [[links]], excerpt, frontmatter and sections. Touches no files. Server only.
import { stripBlockId } from '#/lib/blocks'
import { escapeRe } from '#/lib/escape-re'
import { withoutComments, withoutMarks } from '#/lib/marks'
import { fullTarget } from '#/lib/note-links'
import { inlineTags, isUnder, splitFrontmatter } from '#/lib/tags'

// Bounded, here and below: a long run of [ would be searched to its end from each one.
export const WIKILINK = /(!?)\[\[([^\]\n]{1,1000}?)\]\]/g

/** Splits 'Note#Heading|shown' into its parts. */
export function parseLink(inner: string) {
  const [target, alias] = splitOnce(inner, '|')
  // In a table the | is written \|.
  const [note, heading] = splitOnce(alias === undefined ? target : target.replace(/\\$/, ''), '#')
  return { note: note.trim(), heading: heading?.trim(), alias: alias?.trim() }
}
function splitOnce(s: string, sep: string): [string, string | undefined] {
  const i = s.indexOf(sep)
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + 1)]
}

/** The notes a text links to, as written; a relative one (../Trips/Tour) from the top of the notes, for a note in `folder`. */
export function targetsOf(body: string, folder = '') {
  const out = new Set<string>()
  for (const m of stripCode(body).matchAll(WIKILINK)) {
    const { note } = parseLink(m[2])
    if (note) out.add(note)
  }
  // [text](Other%20note.md): only relative links ending in .md count, as in Obsidian.
  for (const m of stripCode(body).matchAll(/\]\(([^)\s]{1,4000})\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(m[1])) continue
    let href = m[1]
    try {
      href = decodeURIComponent(href)
    } catch {}
    const note = splitOnce(href, '#')[0]
    if (/\.md$/i.test(note)) out.add(note)
  }
  return [...out].map((t) => fullTarget(t, folder)).filter(Boolean)
}

/** Code blocks and inline code don't hold links. */
export const CODE = /```[\s\S]*?```|`[^`\n]*`/g
const CODE_BLOCK = /```[\s\S]*?```/g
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
export function retargetLinks(body: string, to: (target: string) => string | null) {
  return outsideCode(body, (text) => text
    .replace(WIKILINK, (all: string, bang: string, inner: string) => {
      const [written, alias] = splitOnce(inner, '|')
      // In a table the | is written \|, and stays so.
      const bar = alias !== undefined && written.endsWith('\\') ? '\\|' : '|'
      const [note, heading] = splitOnce(bar === '|' ? written : written.slice(0, -1), '#')
      const now = note.trim() ? to(note.trim()) : null
      if (now === null) return all
      return `${bang}[[${now}${heading !== undefined ? '#' + heading : ''}${alias !== undefined ? bar + alias : ''}]]`
    })
    .replace(/(\[[^\]\n]{0,2000}\]\()([^)\s]{1,4000})\)/g, (all: string, head: string, href: string) => {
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

export const indentOf = (l: string) => /^\s*/.exec(l)![0].replace(/\t/g, '    ').length
export const dedent = (lines: string[]) => {
  const min = Math.min(...lines.filter((l) => l.trim()).map(indentOf))
  return lines.map((l) => l.slice(Math.min(min, /^\s*/.exec(l)![0].length)))
}

/** A line of markdown as plain text: links as their text, no list marks, checkbox, quote or emphasis. */
export function plainLine(line: string) {
  return withoutMarks(stripBlockId(line))
    .trim()
    .replace(WIKILINK, (_m, _e, inner: string) => {
      const { note, heading, alias } = parseLink(inner)
      return alias || note || heading || ''
    })
    .replace(/!?\[([^\]]{0,2000})\]\([^)]{0,4000}\)/g, '$1')
    // A checkbox can be escaped (`\[x]`: daily-review's archived originals, kept off the to-do list).
    .replace(/^[-*+]\s*(\\?\[[ xX/-]\\?\]\s*|\([ xX]\)\s+)?|^\d+\.\s*|^>\s*/, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!>])/g, (_m, c: string) => (c === '*' || c === '_' || c === '`' ? '' : c))
    .replace(/[*_`]/g, '')
    .trim()
}

/** One line for lists: the first line with text, without markdown. */
export function excerpt(body: string) {
  const { content } = splitFrontmatter(body)
  // Not a block of code; `code` in a line is words of it.
  for (const raw of withoutComments(content.replace(CODE_BLOCK, '')).split('\n')) {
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

/**
 * Puts a line at the end of a `## heading` section (before the next heading of the same or a higher
 * level), or at the end of the note if there's no such heading (with `create`, under a new one there).
 */
export function insertUnderHeading(body: string, heading: string, line: string, { create = false } = {}) {
  const lines = body.split('\n')
  const re = new RegExp(`^##\\s+${escapeRe(heading)}\\s*$`, 'i')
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

export const IMAGE_IN_NOTE = /!\[[^\]]*\]\([^)]+\)|!\[\[[^\]]+\.(png|jpe?g|gif|webp|avif|svg|heic)(\|[^\]]*)?\]\]/i
