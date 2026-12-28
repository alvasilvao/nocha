// Quoting selected text somewhere else (components/QuoteSelection.tsx): the words as they are now,
// frozen, as a markdown quote whose last line links back to where they came from:
//
//   > Third-tier Antequera knock Villarreal out on penalties
//   > — [[Notes/Football ideas#^k3f9a|Football ideas]]
//
// The link goes to the very line the quote starts on: its block id (` ^k3f9a`, written into it when
// quoted) or its heading (lib/blocks.ts anchorQuote). A post links to the post in its channel, at that
// line (/messages/48?b=^k3f9a, routes/messages.$id.tsx), whether or not it's a note. The live quotes of a whole line
// or section are ![[…]] (lib/blocks.ts).

/**
 * Where a quote comes from: a note (by its id), a message (a post; with `note` too if it's a note's
 * post), how the link back reads, and `ref`, the line in the note (what goes after `#`), once known.
 */
export type QuoteSource = { note?: string; msg?: number; label: string; ref?: string }

/** The attribute that marks an element's text as quotable, from that source. */
export const quoteAttr = (src: QuoteSource) => ({ 'data-quote': JSON.stringify(src) })

export function readQuoteAttr(el: Element): QuoteSource | null {
  try {
    const v = JSON.parse(el.getAttribute('data-quote') ?? 'null') as QuoteSource | null
    return v && typeof v.label === 'string' ? v : null
  } catch {
    return null
  }
}

/** "16 Dec", "16 Dec 2025" for another year. */
export function shortDate(t: number) {
  const d = new Date(t)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
}

/** The quote's markdown: each line of the text as `> …` (blank lines kept once), then the link back. */
export function quoteMarkdown(text: string, src: QuoteSource) {
  const out: string[] = []
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    // A block id (` ^k3f9a`) isn't part of the words.
    const line = raw.replace(/(?:^|\s)\^[A-Za-z0-9-]+\s*$/, '').trim()
    if (line) out.push(`> ${line}`)
    else if (out.length && out.at(-1) !== '>') out.push('>')
  }
  while (out.at(-1) === '>') out.pop()
  const label = src.label.replace(/[[\]|]/g, '').trim() || 'source'
  const ref = src.ref?.replace(/[[\]|#\n]/g, '').trim()
  const link = src.msg
    ? `[${label}](/messages/${src.msg}${ref ? `?b=${encodeURIComponent(ref)}` : ''})`
    : src.note
      ? `[[${src.note}${ref ? `#${ref}` : ''}|${label}]]`
      : label
  out.push(`> — ${link}`)
  return out.join('\n') + '\n'
}

const QUOTED = /^ {0,3}>/
const SOURCE = /^ {0,3}>\s*—\s+(?:\[\[([^\]\n]+)\]\]|\[(?:\\.|[^\]\\\n])*\]\((\/(?:messages|m)\/\d+[^)\s]*)\))\s*$/

/** What a quote's last line links back to: a [[link]]'s inside, or a message's address (/messages/48?b=^k3f9a). */
export function quoteSource(line: string) {
  const m = SOURCE.exec(line)
  return m ? (m[1] ?? m[2]) : null
}

/** The quote around line `n` (from 1), its last line the one that says where it's from; null if there's none. */
export function quoteAround(line: (n: number) => string, count: number, n: number) {
  let end = n
  while (!quoteSource(line(end))) if (++end > count || !QUOTED.test(line(end))) return null
  let start = n
  while (start > 1 && QUOTED.test(line(start - 1)) && !quoteSource(line(start - 1))) start--
  return { start, end, source: quoteSource(line(end))! }
}
