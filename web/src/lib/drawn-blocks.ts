// The blocks of a note that the editor shows as a post does, drawn by the server (markdown.server.ts), until the cursor
// is in them: a table, a callout (`> [!note] …`). A quote of another note is one too, by its target (lib/blocks.ts).
// (Code blocks and rules are lines like others: live-preview.ts.)

/** Its lines, from 1, both included, and its markdown. */
export type DrawnBlock = { start: number; end: number; md: string }

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const QUOTE = /^ {0,3}>/
const CALLOUT = /^ {0,3}>\s*\[![a-z][\w-]*\]/i
const DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
/** What ends a table, besides a blank line. */
const OTHER = /^ {0,3}(?:>|#{1,6}\s|`{3,}|~{3,}|[-*+]\s|\d+[.)]\s)|^ {4}/

/** Drawing takes longer the longer it is, and one this long is hardly read. */
export const MAX_BLOCK_CHARS = 20_000

/** As many as one request draws (functions/notes.ts getEmbeds): more are asked for in several (lib/note-cards.ts). */
export const MAX_CARDS = 100

/** A row's cells, as where each starts and ends in the line: `\|` is a character of one. */
export function rowCells(line: string) {
  const out: { from: number; to: number }[] = []
  let from = 0
  for (let i = 0; i <= line.length; i++) {
    if (i < line.length && (line[i] !== '|' || line[i - 1] === '\\')) continue
    out.push({ from, to: i })
    from = i + 1
  }
  if (out.length > 1 && !line.slice(out[0].from, out[0].to).trim()) out.shift()
  if (out.length > 1 && !line.slice(out.at(-1)!.from).trim()) out.pop()
  return out
}

export function drawnBlocks(lines: string[]): DrawnBlock[] {
  const out: DrawnBlock[] = []
  const add = (start: number, end: number) => {
    const md = lines.slice(start, end).join('\n')
    if (md.length <= MAX_BLOCK_CHARS) out.push({ start: start + 1, end, md })
  }
  let i = 0
  // The frontmatter.
  if (lines[0]?.trimEnd() === '---') {
    const close = lines.findIndex((l, n) => n > 0 && l.trimEnd() === '---')
    if (close > 0) i = close + 1
  }
  while (i < lines.length) {
    const fence = FENCE.exec(lines[i])?.[1]
    if (fence) {
      const closes = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`)
      while (++i < lines.length && !closes.test(lines[i]));
      i++
      continue
    }
    const start = i
    if (QUOTE.test(lines[i])) {
      while (++i < lines.length && QUOTE.test(lines[i]));
      if (CALLOUT.test(lines[start])) add(start, i)
      continue
    }
    const under = lines[i + 1]
    if (lines[i].includes('|') && !OTHER.test(lines[i]) && under?.includes('-') && DELIMITER.test(under) && rowCells(lines[i]).length === rowCells(under).length) {
      i += 2
      while (i < lines.length && lines[i].trim() && !OTHER.test(lines[i])) i++
      add(start, i)
      continue
    }
    i++
  }
  return out
}

/** What to ask the server to draw for `key`: a block's markdown is itself, a quote's is its target. */
export const cardMarkdown = (key: string) => (key.includes('\n') || key.startsWith('>') || /^ {1,3}>/.test(key) ? key : `![[${key}]]`)
