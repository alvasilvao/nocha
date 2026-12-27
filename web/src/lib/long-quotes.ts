// The quotes in a note that are long enough to show only their start (components/quote-folds.ts).

/** A quote's lines, from 0, each end not included: all of it, and without the line that says where it's from. */
export type LongQuote = { start: number; bodyEnd: number; end: number }

/** More than about three lines on a computer. */
const LONG_CHARS = 280
const LONG_LINES = 4

const QUOTE = /^ {0,3}>/
const CALLOUT = /^ {0,3}>\s*\[!/
/** Its last line: `> — [Tutor · 27 Dec](/messages/48)` (lib/quote.ts writes it). */
const SOURCE = /^ {0,3}>\s*—\s/
const FENCE = /^\s*(```|~~~)/

export function longQuotes(lines: string[]): LongQuote[] {
  const out: LongQuote[] = []
  let fence = false
  for (let i = 0; i < lines.length; i++) {
    if (FENCE.test(lines[i])) fence = !fence
    if (fence || !QUOTE.test(lines[i])) continue
    const start = i
    while (i + 1 < lines.length && QUOTE.test(lines[i + 1])) i++
    const end = i + 1
    if (CALLOUT.test(lines[start])) continue
    const bodyEnd = end - start > 1 && SOURCE.test(lines[end - 1]) ? end - 1 : end
    const body = lines.slice(start, bodyEnd)
    if (body.length > LONG_LINES || body.join('').length > LONG_CHARS) out.push({ start, bodyEnd, end })
  }
  return out
}

/** A quote's words, without its markdown. */
export const quoteText = (lines: string[]) =>
  lines
    .map((l) =>
      l
        .replace(/^ {0,3}>\s?/, '')
        .replace(/^#{1,6}\s+/, '')
        .replace(/^(\s*)[-*+]\s+/, '$1• ')
        .replace(/!?\[\[(?:[^\]\n|]*\|)?([^\]\n]+)\]\]/g, '$1')
        .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
        .replace(/(\*\*|__|~~|`)(.+?)\1/g, '$2')
        .replace(/(?<![\w*])\*(\S(?:.*?\S)?)\*(?![\w*])/g, '$1')
        .replace(/\\([!-/:-@[-`{-~])/g, '$1'),
    )
    .filter((l) => l.trim())
    .join('\n')
