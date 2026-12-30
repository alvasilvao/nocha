// Block references, as in Obsidian: a line ending in ` ^k3f9a` (its block id) can be linked to,
// `[[Note#^k3f9a]]`, or quoted, `![[Note#^k3f9a]]`: the quote shows that line as it is now (a list
// item with the lines indented under it). The id is written into the line the first time it's quoted
// (NoteEditor's blockRef). It's hidden off the cursor's line, in posts and on the to-do page.
// Runs in the page and on the server.
import { withoutFootnotes } from '#/lib/footnotes'

/** A block id at the end of a line: group 1 is the id. */
const BLOCK_ID = /(?:^|\s)\^([A-Za-z0-9-]+)\s*$/

/** The line's block id, or null. */
export const blockIdOf = (line: string) => BLOCK_ID.exec(line)?.[1] ?? null

/** The line without its block id. */
export const stripBlockId = (line: string) => line.replace(BLOCK_ID, '').trimEnd()

/** A new id: 6 letters and digits, not already in the note. */
export function newBlockId(body: string) {
  for (;;) {
    let id = ''
    for (let i = 0; i < 6; i++) id += 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]
    if (!body.includes('^' + id)) return id
  }
}

/** An embed alone on its line (`![[Note#^id]]`, spaces around allowed): its target, or null. */
export const lineEmbed = (line: string) => /^\s*!\[\[([^\]\n]+?)\]\]\s*$/.exec(line)?.[1] ?? null

// ── Where a quote came from (components/QuoteSelection.tsx) ──────────────────────────────

/** A line's words as they read on screen: without markdown marks, links as their text, lower case. */
export function plainLine(line: string) {
  return withoutFootnotes(stripBlockId(line))
    .replace(/!?\[\[([^\]|\n]+)\|([^\]\n]+)\]\]/g, '$2')
    .replace(/!?\[\[([^\]\n]+)\]\]/g, (_, t: string) => t.replace(/#\^?/g, ' '))
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}\s+|>\s?|(?:[-*+]|\d+[.)])\s+(?:(?:\[[ xX/-]\]|\([ xX]\))\s+)?)+/, '')
    .replace(/[*_`~=]|%%/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** A heading's text (`## Plan for today` → 'Plan for today'), or null if the line isn't one. */
const headingOf = (line: string) => {
  const m = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(stripBlockId(line))
  return m ? m[1].replace(/[[\]|#^]/g, '').trim() || null : null
}

/** A heading as a plain id for a URL: lower case, dashes ('Plan for today' → 'plan-for-today'). */
export const headingSlug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')

/** Lines a quote can't point at: empty, a ![[quote]], a code fence, a rule, frontmatter fences. */
const unpointable = (line: string) => !line.trim() || !!lineEmbed(line) || /^\s*(```|~~~)/.test(line) || /^\s*(-{3,}|\*{3,})\s*$/.test(line)

/**
 * The line a quote starts on: the first line holding the words of the quote's first line (as they read,
 * so a quote of a post's rendered text finds its markdown). `hint`, the line it's thought to be on, wins
 * if it matches. -1 if none does (the note changed since, or the words are too few to tell).
 */
export function findQuotedLine(body: string, text: string, hint?: number) {
  const first = text.split('\n').map(plainLine).find(Boolean)
  if (!first || first.length < 3) return -1
  const lines = body.split('\n')
  const matches = (i: number) => i >= 0 && i < lines.length && !unpointable(lines[i]) && plainLine(lines[i]).includes(first)
  if (hint !== undefined && matches(hint)) return hint
  let inCode = false
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) inCode = !inCode
    else if (!inCode && matches(i)) return i
  }
  return -1
}

/**
 * Marks the line a quote starts on so a link can point at it: a heading by its text, any other line by
 * its block id, written now if it has none. The body (changed or not) and what goes after `#`, or null.
 */
export function anchorQuote(body: string, text: string, hint?: number): { body: string; ref: string } | null {
  const i = findQuotedLine(body, text, hint)
  if (i < 0) return null
  const lines = body.split('\n')
  const line = lines[i]
  const heading = headingOf(line)
  if (heading && !blockIdOf(line)) return { body, ref: heading }
  const have = blockIdOf(line)
  if (have) return { body, ref: '^' + have }
  const id = newBlockId(body)
  lines[i] = line.trimEnd() + ` ^${id}`
  return { body: lines.join('\n'), ref: '^' + id }
}

/** How deep a heading's line is (`##`: 2); 0 for any other line. */
export const headingLevel = (line: string) => /^(#{1,6})\s/.exec(line)?.[1].length ?? 0

/**
 * The line a link's `#…` points at: `^id` by its block id, else a heading by its text, or one under another by both
 * (`Trips#Stages`). -1 if gone.
 */
export function findRefLine(body: string, ref: string) {
  const lines = body.split('\n')
  if (ref.startsWith('^')) {
    const id = ref.slice(1).toLowerCase()
    return lines.findIndex((l) => blockIdOf(l)?.toLowerCase() === id)
  }
  const names = ref.split('#').map(headingSlug).filter(Boolean)
  const slugs = lines.map((l) => {
    const h = headingOf(l)
    return h ? headingSlug(h) : null
  })
  /** The last of `names` from the k-th on, each in the section of the one before: lines `from` to `to`. */
  const under = (k: number, from: number, to: number): number => {
    for (let i = from; i < to; i++) {
      if (slugs[i] !== names[k]) continue
      if (k === names.length - 1) return i
      let end = i + 1
      while (end < to && !(headingLevel(lines[end]) > 0 && headingLevel(lines[end]) <= headingLevel(lines[i]))) end++
      const hit = under(k + 1, i + 1, end)
      if (hit >= 0) return hit
    }
    return -1
  }
  const hit = names.length ? under(0, 0, lines.length) : -1
  // One without letters or digits (`## 🔭`).
  return hit >= 0 ? hit : lines.findIndex((l) => headingOf(l)?.toLowerCase() === ref.trim().toLowerCase())
}
