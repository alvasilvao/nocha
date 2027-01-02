// What Search shows of a note or a post: its text as it reads, not as it's written in the file, around the words found. Server only.
import { stripBlockId } from '#/lib/blocks'
import { escapeRe } from '#/lib/escape-re'
import { escapeHtml } from '#/lib/html'
import { withoutMarks } from '#/lib/marks'
import { fold } from '#/server/notes-search.server'
import { WIKILINK, parseLink } from '#/server/notes-text.server'
import { splitFrontmatter } from '#/lib/tags'

/** A line without its markdown: links as their words, ✓ or ☐ for a to-do or checklist item, • for a list's. #tags and ~channels stay. */
function readable(line: string) {
  return withoutMarks(stripBlockId(line))
    .replace(/^\s*(?:>\s?)+/, '') // a quote
    .replace(/^\s*\[![\w-]+\][+-]?\s*/, '') // a callout's kind
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*(?:[-*_]\s*){3,}$|^\s*\|?(?:\s*:?-{2,}:?\s*\|)+[\s:|-]*$/, '') // a rule, a table's
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\\?\[([ xX/-])\\?\]|\(([ xX])\))(?:\s+|$)/, (_m, a?: string, b?: string) => (a === '-' ? '✕ ' : (a ?? b) === ' ' || a === '/' ? '☐ ' : '✓ '))
    .replace(/^\s*[-*+]\s+/, '• ')
    .replace(WIKILINK, (_m, _e, inner: string) => {
      const { note, heading, alias } = parseLink(inner)
      return alias || note.split('/').pop() || heading?.replace(/^\^.*/, '') || ''
    })
    .replace(/!?\[([^\]]{0,2000})\]\([^)]{0,4000}\)/g, '$1')
    .replace(/https?:\/\/(?:www\.)?([^\s?#)>]+)[^\s)>]*/g, '$1')
    .replace(/[*`]+|~~|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu, '')
    .replace(/\\([^\p{L}\p{N}\s])/gu, '$1')
    .replace(/\|/g, ' ')
}

/** `title`: a first heading that repeats it adds nothing. */
function plainOf(body: string, title?: string) {
  const { content } = splitFrontmatter(body)
  const text = title === undefined ? content : content.replace(/^\s*#\s+(.*)\n?/, (line, h: string) => (fold(h.trim()) === fold(title) ? '' : line))
  return text.replace(/<!--[\s\S]*?-->/g, ' ').split('\n').map(readable).join(' ').replace(/\s+/g, ' ').trim()
}

const LONG = 180

/** Escaped HTML with <mark> around the `words` (folded); without them, or with none in the text, its opening. */
export function snippetOf(body: string, words: string[], title?: string) {
  // Fold char by char, one char each, so positions in the folded text match the original.
  const chars = [...plainOf(body, title)]
  // (emoji and other two-unit chars become one placeholder unit).
  const flat = chars.map((c) => (fold(c).length === 1 ? fold(c) : c.length === 1 ? c : '\uFFFD')).join('')
  const any = words.map(escapeRe).join('|')
  // Where a word starts with it, before one that has it inside.
  const at = any ? [`(?<![\\p{L}\\p{N}])(?:${any})`, any].map((r) => flat.search(new RegExp(r, 'u'))).find((i) => i >= 0) : undefined
  const from = Math.max(0, (at ?? 0) - 50)
  const to = Math.min(chars.length, from + LONG)
  let html = ''
  let last = from
  if (at !== undefined)
    for (const m of flat.slice(from, to).matchAll(new RegExp(any, 'g'))) {
      const a = from + m.index
      html += escapeHtml(chars.slice(last, a).join('')) + '<mark>' + escapeHtml(chars.slice(a, a + m[0].length).join('')) + '</mark>'
      last = a + m[0].length
    }
  html += escapeHtml(chars.slice(last, to).join(''))
  return (from > 0 ? '…' : '') + html + (to < chars.length ? '…' : '')
}
