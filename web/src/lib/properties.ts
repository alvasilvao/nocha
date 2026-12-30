// A note's properties (its frontmatter), read for showing: in the editor (components/frontmatter.ts) and over a saved
// article (components/Properties.tsx).
import { splitFrontmatter } from '#/lib/tags'

export type Property = { key: string; values: string[] }

/** A `[a, "b, c"]` list's items: a comma inside quotes is the item's. */
const listItems = (s: string) => [...s.matchAll(/\s*("(?:[^"\\]|\\.)*"\s*|'[^']*'\s*|[^,]*)(?:,|$)/g)].map((m) => m[1])

/** `key: value`, `key: [a, b]` and `key:` with `- a` lines under it. Anything else stays with its key. */
export function properties(lines: string[]) {
  const out: Property[] = []
  const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, '$2')
  for (const line of lines) {
    const m = /^([^\s#:-][^:]*):(?:\s+(.*))?$/.exec(line)
    if (m) {
      let value = (m[2] ?? '').trim()
      const list = /^\[(?!\[)(.*)\]$/.exec(value)
      if (list) value = list[1]
      const isTags = /^tags?$/i.test(m[1])
      const values = isTags ? value.split(/[,\s]+/) : list ? listItems(value) : [value]
      out.push({ key: m[1], values: values.map(unquote).filter(Boolean) })
    } else if (line.trim() && !line.startsWith('#')) {
      out.at(-1)?.values.push(unquote(line.trim().replace(/^-\s+/, '')))
    }
  }
  return out
}

/** Those of a note, from its text; none without frontmatter. */
export function propertiesOf(body: string) {
  const m = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(body)
  return m ? properties(m[1].split('\n')) : []
}

/** A note's other names: its frontmatter's `aliases:` (or `alias:`), as Obsidian has them, each once. */
export function aliasesOf(body: string): string[] {
  const { frontmatter } = splitFrontmatter(body)
  if (!frontmatter || !/^alias(?:es)?\s*:/im.test(frontmatter)) return []
  const found = properties(frontmatter.split(/\r?\n/)).filter((p) => /^alias(?:es)?$/i.test(p.key.trim()))
  return [...new Set(found.flatMap((p) => p.values))]
}
